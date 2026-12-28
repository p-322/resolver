// The program: an entrance for visitors, and one for the lists that another program sends in.
import { createHash, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  createServer,
  type IncomingMessage,
  type RequestListener,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import {
  isPreviewService,
  languageFor,
  placeFor,
  PREVIEW_SERVICES,
  readPath,
  wantsJson,
} from "./asked.ts";
import { checkSettings, Wrong } from "./check.ts";
import { openFiles, Unreachable, type Files } from "./files.ts";
import { openLists, parseJson, type Lists } from "./lists.ts";
import {
  infoJson,
  infoText,
  page,
  PAGE_LANGUAGES,
  previewPage,
  type PageKind,
} from "./pages.ts";
import type { Entry, Name, Settings } from "./types.ts";

export type { Entry, List, Name, Settings, Source } from "./types.ts";

export interface Listen {
  host: string;
  port: number;
}

export interface Resolver {
  /** Where visitors come in. */
  url: string;
  /** Where lists are sent to, when that is on. */
  receiveUrl: string | null;
  close: () => Promise<void>;
}

/** The largest list that may be sent in. */
const MAX_LIST_BYTES = 64 * 1024 * 1024;

const ROBOTS = `${PREVIEW_SERVICES.map((one) => `User-agent: ${one}\nAllow: /\n`).join("\n")}
User-agent: *
Disallow: /
`;

interface Answer {
  status: number;
  headers: Record<string, string>;
  body: string;
}

const text = (status: number, body: string): Answer => ({
  status,
  headers: { "content-type": "text/plain; charset=utf-8" },
  body,
});

/** The address with the visitor's own words, and then the entry's that are not there yet. */
function withWords(
  address: string,
  words: URLSearchParams,
  add: Record<string, string> = {},
): string {
  const own = Object.entries(add);
  // Nothing to add: the address goes out as it stands in the list.
  if (words.size === 0 && own.length === 0) return address;
  const url = new URL(address);
  for (const name of new Set(words.keys())) url.searchParams.delete(name);
  for (const [name, value] of words) url.searchParams.append(name, value);
  for (const [name, value] of own) {
    if (!url.searchParams.has(name)) url.searchParams.set(name, value);
  }
  return url.href;
}

/** The answer to one visitor, which code it was about, and why it could not be looked up. */
type Visit = (request: IncomingMessage) => Promise<{
  name: string | null;
  code: string;
  answer: Answer;
  why?: string;
}>;

function visits(settings: Settings, lists: Lists): Visit {
  const names = new Map(Object.entries(settings.names));
  const files = new Map<string, Files>();
  /** Names may share files, and read the codes in them each in its own way. */
  const filesKey = (
    source: { files: string; characters: number },
    ark: boolean,
  ): string => `${source.files} ${String(source.characters)} ${String(ark)}`;
  for (const { find, ark } of names.values()) {
    const hasArks = ark !== undefined;
    for (const source of find) {
      if ("files" in source) {
        files.set(
          filesKey(source, hasArks),
          openFiles(source.files, source.characters, hasArks),
        );
      }
    }
  }

  /** The first place that knows one of these codes. A rule has no entry, only an address. */
  const look = async (
    name: Name,
    readings: ReturnType<typeof readPath>["readings"],
  ): Promise<
    | { entry: Entry; language: string | null }
    | { rule: string; code: string }
    | null
  > => {
    const hasArks = name.ark !== undefined;
    for (const source of name.find) {
      if ("rule" in source) {
        const code = readings[0]?.code;
        if (code !== undefined) return { rule: source.rule, code };
        continue;
      }
      for (const { code, language } of readings) {
        if ("list" in source) {
          const entry = lists.find(source.list, code, hasArks);
          if (entry !== undefined) return { entry, language };
        } else {
          const address = await files
            .get(filesKey(source, hasArks))
            ?.find(code);
          if (address !== undefined) {
            return { entry: { code, to: [{ address }] }, language };
          }
        }
      }
    }
    return null;
  };

  return async (request) => {
    const { headers } = request;
    const [path = "/", ...rest] = (request.url ?? "/").split("?");
    const words = new URLSearchParams(rest.join("?"));
    const host = (headers.host ?? "").toLowerCase().replace(/:\d+$/u, "");
    const name = names.get(host);
    const done = (
      code: string,
      answer: Answer,
    ): { name: string | null; code: string; answer: Answer } => ({
      name: name === undefined ? null : host,
      code,
      answer,
    });

    if (request.method !== "GET" && request.method !== "HEAD") {
      const answer = text(405, "Only GET and HEAD.\n");
      answer.headers.allow = "GET, HEAD";
      return done("", answer);
    }
    if (path === "/_health") return done("", text(200, "ok"));
    if (path === "/robots.txt") return done("", text(200, ROBOTS));

    const show = (
      status: number,
      kind: PageKind,
      code: string,
      language: string | null = null,
    ): Answer => {
      const available = PAGE_LANGUAGES.filter(
        (one) => name === undefined || name.languages.includes(one),
      );
      const wanted = languageFor(
        available,
        [language, words.get("lang")],
        headers,
      );
      return {
        status,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
        },
        body: page(
          kind,
          available.find((one) => one === wanted) ?? available[0] ?? "en",
          code,
        ),
      };
    };
    const sendOn = (address: string): Answer => ({
      status: 302,
      headers: { location: address },
      body: "",
    });

    if (name === undefined) return done("", show(404, "unknown", ""));
    const { written, readings } = readPath(path, name);
    let found: Awaited<ReturnType<typeof look>>;
    try {
      found = readings.length === 0 ? null : await look(name, readings);
    } catch (error: unknown) {
      if (!(error instanceof Unreachable)) throw error;
      const answer = show(503, "unreachable", written);
      answer.headers["retry-after"] = "60";
      return { ...done(written, answer), why: error.message };
    }
    if (found === null) return done(written, show(404, "unknown", written));

    if ("rule" in found) {
      const code = found.code
        .split("/")
        .map(encodeURIComponent)
        .join("/")
        .replaceAll("%3A", ":");
      return done(
        found.code,
        sendOn(
          withWords(
            found.rule.replace("{code}", () => code),
            words,
          ),
        ),
      );
    }

    const { entry, language } = found;
    const { code } = entry;
    if (entry.state === "registered") {
      return done(code, show(200, "registered", code, language));
    }
    if (entry.state === "withdrawn") {
      return done(code, show(410, "withdrawn", code, language));
    }
    if (words.has("info")) {
      if (wantsJson(headers)) {
        const answer = text(200, infoJson(entry));
        answer.headers["content-type"] = "application/json; charset=utf-8";
        return done(code, answer);
      }
      return done(code, text(200, infoText(entry)));
    }
    const address = placeFor(
      entry.to ?? [],
      name,
      [language, words.get("lang")],
      headers,
    );
    if (address === undefined) return done(code, show(404, "unknown", written));
    const destination = withWords(address, words, entry.add);
    if (entry.preview !== undefined && isPreviewService(headers)) {
      return done(code, {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "public, max-age=300",
        },
        body: previewPage(entry.preview, `https://${host}${path}`, destination),
      });
    }
    return done(code, sendOn(destination));
  };
}

function send(
  request: IncomingMessage,
  response: ServerResponse,
  answer: Answer,
): void {
  response.writeHead(answer.status, {
    ...answer.headers,
    "content-length": String(Buffer.byteLength(answer.body)),
  });
  response.end(request.method === "HEAD" ? undefined : answer.body);
}

/** The body, or null when it is larger than a list may be. */
async function bodyOf(request: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_LIST_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function receiving(
  request: IncomingMessage,
  settings: Settings,
  lists: Lists,
): Promise<Answer> {
  const list = /^\/lists\/([\w-]+)$/u.exec(request.url ?? "")?.[1] ?? "";
  const expected = Object.hasOwn(settings.receive ?? {}, list)
    ? settings.receive?.[list]?.keySha256
    : undefined;
  if (expected === undefined) return text(404, "There is no such list.\n");
  const key = /^Bearer (.+)$/u.exec(request.headers.authorization ?? "")?.[1];
  const given = createHash("sha256")
    .update(key ?? "")
    .digest();
  if (
    key === undefined ||
    !timingSafeEqual(given, Buffer.from(expected, "hex"))
  ) {
    return text(401, "The key is missing or wrong.\n");
  }
  if (request.method === "PUT") {
    const body = await bodyOf(request);
    if (body === null) return text(413, "The list is too large.\n");
    try {
      await lists.receive(list, body);
    } catch (error: unknown) {
      if (error instanceof Wrong) return text(422, `${error.message}\n`);
      throw error;
    }
  } else if (request.method !== "GET") {
    return text(405, "Only GET and PUT.\n");
  }
  const answer = text(200, JSON.stringify(lists.about(list)));
  answer.headers["content-type"] = "application/json; charset=utf-8";
  return answer;
}

async function listen(
  handler: RequestListener,
  { host, port }: Listen,
): Promise<{ server: Server; url: string }> {
  const server = createServer(handler);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, resolve);
  });
  const address = server.address() as AddressInfo;
  return { server, url: `http://${host}:${String(address.port)}` };
}

const close = (server: Server): Promise<void> =>
  new Promise((resolve) => {
    server.close(() => {
      resolve();
    });
    server.closeIdleConnections();
  });

/** Start with the folder that holds resolver.json and lists/. */
export async function startResolver(options: {
  folder: string;
  listen: Listen;
  /** A second entrance, for lists. It must not be reachable from the internet. */
  receive?: Listen;
  /** Gets a line for what goes wrong. An ordinary visit leaves none. */
  log?: (line: string) => void;
}): Promise<Resolver> {
  const file = join(options.folder, "resolver.json");
  const settings = checkSettings(parseJson(await readFile(file, "utf8")));
  if ((settings.receive === undefined) !== (options.receive === undefined)) {
    throw new Wrong(
      settings.receive === undefined
        ? "there is an entrance for lists, and resolver.json has no receive"
        : "resolver.json has receive, and there is no entrance for lists",
    );
  }
  const lists = await openLists(options.folder, settings);
  const visit = visits(settings, lists);
  const log = (line: Record<string, unknown>): void => {
    options.log?.(JSON.stringify({ at: new Date().toISOString(), ...line }));
  };
  /** Whatever goes wrong here is ours: the visitor gets an answer, and the next one too. */
  const failed = (
    request: IncomingMessage,
    response: ServerResponse,
    error: unknown,
  ): void => {
    log({
      severity: "error",
      problem: error instanceof Error ? error.stack : String(error),
    });
    if (!response.headersSent) send(request, response, text(500, "Error\n"));
  };

  const visitors = await listen((request, response) => {
    visit(request).then(
      ({ name, code, answer, why }) => {
        if (why !== undefined) {
          log({
            severity: "error",
            name,
            code: code.slice(0, 200),
            status: answer.status,
            why,
          });
        }
        answer.headers["x-robots-tag"] = "noindex, nofollow, noarchive";
        answer.headers.vary = "Accept, Accept-Language, User-Agent";
        send(request, response, answer);
      },
      (error: unknown) => {
        failed(request, response, error);
      },
    );
  }, options.listen);

  const senders =
    options.receive === undefined
      ? null
      : await listen((request, response) => {
          receiving(request, settings, lists).then(
            (answer) => {
              if (answer.status !== 200) {
                // The sender is told, and it is the sender that has something to do.
                log({
                  severity: "warn",
                  list: request.url,
                  status: answer.status,
                  why: answer.body.trim(),
                });
              }
              send(request, response, answer);
            },
            (error: unknown) => {
              failed(request, response, error);
            },
          );
        }, options.receive);

  return {
    url: visitors.url,
    receiveUrl: senders?.url ?? null,
    close: async () => {
      await Promise.all([
        close(visitors.server),
        ...(senders === null ? [] : [close(senders.server)]),
      ]);
    },
  };
}
