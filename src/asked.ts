// What a visitor asks for: which codes an address may mean, and what the browser prefers.
import type { IncomingHttpHeaders } from "node:http";
import { arkKey, keyFor } from "./spelling.ts";
import type { Entry, Name } from "./types.ts";

/** One way to read the address: a code, and the language behind it if that was one. */
export interface Reading {
  code: string;
  language: string | null;
}

export interface Asked {
  /** The code as it stands in the address, for the page that does not know it. */
  written: string;
  /** Every way to read it, the most literal first. None when it cannot be a code of this name. */
  readings: Reading[];
}

const NOT_A_CODE: Asked = { written: "", readings: [] };

/** Is this the number of the name's ARKs? Neither hyphens nor capitals count in it. */
const isNumberOf = (name: Name, number: string): boolean =>
  name.ark !== undefined &&
  arkKey(number).toLowerCase() === arkKey(name.ark).toLowerCase();

/** Read the path of an address under a name. */
export function readPath(path: string, name: Name): Asked {
  const hasArks = name.ark !== undefined;
  const key = keyFor(hasArks);
  let whole: string;
  try {
    whole = decodeURIComponent(path);
    // An ARK copied from a text may have the end of a line in it.
    if (hasArks) whole = whole.replace(/[\t\r\n]+/gu, "");
    whole = whole.replace(/^\/+|\/+$/gu, "");
  } catch {
    return NOT_A_CODE;
  }
  const ark = /^ark:\/?([^/]+)\/+(.+)$/iu.exec(whole);
  const code = ark?.[2] ?? whole;
  if (
    code === "" ||
    /\p{Cc}/u.test(code) ||
    code.split("/").some((part) => part === "." || part === "..") ||
    (ark === null ? name.arkOnly === true : !isNumberOf(name, ark[1] ?? ""))
  ) {
    return { written: whole, readings: [] };
  }
  const readings: Reading[] = [];
  const add = (one: string, language: string | null): void => {
    readings.push({ code: one, language });
    const [start = "", ...rest] = one.split("/");
    if (
      name.slashesFor !== undefined &&
      rest.length > 0 &&
      key(start) === key(name.slashesFor)
    ) {
      readings.push({ code: one.replaceAll("/", ":"), language });
    }
  };
  add(code, null);
  const last = /^(.+?)\/+([^/]+)$/u.exec(code);
  const language = key(last?.[2]?.toLowerCase() ?? "");
  if (last?.[1] !== undefined && name.languages.includes(language)) {
    add(last[1], language);
  }
  return { written: whole, readings };
}

/** What a header such as Accept asks for, what is wanted most first. */
function preferences(header: string | undefined): string[] {
  return (header ?? "")
    .split(",")
    .map((part) => {
      const [value = "", ...settings] = part.trim().toLowerCase().split(";");
      const weight = settings
        .map((one) => /^\s*q=([\d.]+)\s*$/u.exec(one)?.[1])
        .find((one) => one !== undefined);
      return { value: value.trim(), weight: Number(weight ?? 1) };
    })
    .filter(({ value, weight }) => value !== "" && weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .map(({ value }) => value);
}

/** The first of these languages that the visitor asks for, in the address or in the browser. */
export function languageFor(
  available: readonly string[],
  asked: (string | null)[],
  headers: IncomingHttpHeaders,
): string | undefined {
  const wanted = [
    ...asked.map((one) => one?.toLowerCase()),
    ...preferences(headers["accept-language"]).flatMap((one) => [
      one,
      one.split("-", 1)[0],
    ]),
  ];
  return wanted.find((one) => one !== undefined && available.includes(one));
}

const PAGE = "text/html";

/** Which of an entry's addresses this visitor gets. */
export function placeFor(
  to: NonNullable<Entry["to"]>,
  name: Name,
  asked: (string | null)[],
  headers: IncomingHttpHeaders,
): string | undefined {
  const typeOf = (place: { type?: string }): string => place.type ?? PAGE;
  const types = new Set(to.map(typeOf));
  const type =
    preferences(headers.accept)
      .map((one) => (one === "*/*" || one === "text/*" ? PAGE : one))
      .find((one) => types.has(one)) ??
    (types.has(PAGE) ? PAGE : [...types][0]);
  const places = to.filter((place) => typeOf(place) === type);
  const available = places.flatMap(({ language }) => language ?? []);
  const language =
    languageFor(available, asked, headers) ??
    name.languages.find((one) => available.includes(one));
  return (places.find((place) => place.language === language) ?? places[0])
    ?.address;
}

/** Does this visitor want data, not a page? */
export const wantsJson = (headers: IncomingHttpHeaders): boolean =>
  preferences(headers.accept)[0] === "application/json";

/** The services that fetch a page to show a preview of it. A person's browser is none of these. */
export const PREVIEW_SERVICES = [
  "LinkedInBot",
  "facebookexternalhit",
  "Facebot",
  "Twitterbot",
  "Slackbot",
  "Discordbot",
  "WhatsApp",
  "TelegramBot",
  "Pinterest",
  "Embedly",
  "vkShare",
  "SkypeUriPreview",
];

export function isPreviewService(headers: IncomingHttpHeaders): boolean {
  const agent = (headers["user-agent"] ?? "").toLowerCase();
  return PREVIEW_SERVICES.some((one) => agent.includes(one.toLowerCase()));
}
