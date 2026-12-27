// What every test uses: a resolver started from a folder of its own, asked over real requests, for
// invented names. The numbers and names here belong to nobody.
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import {
  createServer,
  request,
  type IncomingHttpHeaders,
  type Server,
} from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import {
  startResolver,
  type List,
  type Resolver,
  type Settings,
} from "../src/resolver.ts";

export const KEY = "the-key-of-the-lighthouse";
export const LOCAL = { host: "127.0.0.1", port: 0 };
export const LINKEDIN = {
  "user-agent": "LinkedInBot/1.0 (compatible; Mozilla/5.0)",
};

export const sha256 = (text: string): string =>
  createHash("sha256").update(text).digest("hex");

export interface Answer {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
  /** Where it sends the visitor. */
  to: string | undefined;
}

/** Ask for a path under a name, as it stands: no client tidies it up first. */
export function ask(
  url: string,
  name: string,
  path: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
  } = {},
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const { hostname, port } = new URL(url);
    const asking = request(
      {
        hostname,
        port,
        path,
        method: options.method ?? "GET",
        headers: { ...options.headers, host: name },
        agent: false,
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () => {
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks).toString("utf8"),
            to: response.headers.location,
          });
        });
      },
    );
    asking.on("error", reject);
    asking.end(options.body);
  });
}

export interface Running {
  folder: string;
  resolver: Resolver;
  lines: string[];
  get: (
    name: string,
    path: string,
    headers?: Record<string, string>,
  ) => Promise<Answer>;
  /** Send a list in. */
  send: (list: string, body: string, key?: string | null) => Promise<Answer>;
  /** Stop, and start again from the same folder. */
  restart: () => Promise<void>;
}

/** A folder with these settings and lists, removed after the test. */
export async function folderWith(
  context: TestContext,
  settings: unknown,
  lists: Record<string, List | string> = {},
): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "resolver-"));
  context.after(() => rm(folder, { recursive: true, force: true }));
  await mkdir(join(folder, "lists"));
  await writeFile(join(folder, "resolver.json"), JSON.stringify(settings));
  for (const [file, content] of Object.entries(lists)) {
    await writeFile(
      join(folder, "lists", file),
      typeof content === "string" ? content : JSON.stringify(content),
    );
  }
  return folder;
}

/** Lists are named with their file: { "papers.json": … }. */
export async function start(
  context: TestContext,
  settings: Settings,
  lists: Record<string, List | string> = {},
): Promise<Running> {
  const folder = await folderWith(context, settings, lists);
  const lines: string[] = [];
  const begin = (): Promise<Resolver> =>
    startResolver({
      folder,
      listen: LOCAL,
      ...(settings.receive === undefined ? {} : { receive: LOCAL }),
      log: (line) => lines.push(line),
    });
  const running: Running = {
    folder,
    resolver: await begin(),
    lines,
    get: (name, path, headers = {}) =>
      ask(running.resolver.url, name, path, { headers }),
    send: (list, body, key = KEY) =>
      ask(running.resolver.receiveUrl ?? "", "inside", `/lists/${list}`, {
        method: "PUT",
        headers: key === null ? {} : { authorization: `Bearer ${key}` },
        body,
      }),
    restart: async () => {
      await running.resolver.close();
      running.resolver = await begin();
    },
  };
  context.after(() => running.resolver.close());
  return running;
}

/** A web address with files, that counts what is asked of it and can be made to fail. */
export async function startFiles(
  context: TestContext,
  files: Record<string, string>,
): Promise<{ url: string; asked: string[]; fail: (status: number) => void }> {
  const asked: string[] = [];
  let failing = 0;
  const server: Server = createServer((incoming, response) => {
    const path = incoming.url ?? "";
    asked.push(path);
    const content = files[path];
    response.statusCode =
      failing !== 0 ? failing : content === undefined ? 404 : 200;
    response.end(failing !== 0 ? "" : content);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return {
    url: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/`,
    asked,
    fail: (status) => {
      failing = status;
    },
  };
}
