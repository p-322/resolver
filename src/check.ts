// Is it what it should be? Settings and lists are written by hand or by another program, so every
// field is looked at, and what is wrong is said with where it is.
import { keyFor } from "./spelling.ts";
import type { Entry, List, Settings } from "./types.ts";

/** Something is wrong with what was given, in words for the one who gave it. */
export class Wrong extends Error {}

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isWords = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "";

function fields(value: unknown, where: string, allowed: string[]): Fields {
  if (!isFields(value)) throw new Wrong(`${where} is not an object`);
  const strange = Object.keys(value).find((name) => !allowed.includes(name));
  if (strange !== undefined) {
    throw new Wrong(
      `${where}: ${strange} does not exist; it can have ${allowed.join(", ")}`,
    );
  }
  return value;
}

/** Only addresses a browser may be sent to. */
export function isWebAddress(value: unknown): value is string {
  if (typeof value !== "string" || !URL.canParse(value)) return false;
  return ["https:", "http:"].includes(new URL(value).protocol);
}

function checkSource(value: unknown, where: string): void {
  const source = fields(value, where, ["list", "files", "characters", "rule"]);
  const kinds = ["list", "files", "rule"].filter((kind) => kind in source);
  if (kinds.length !== 1) {
    throw new Wrong(`${where} must have one of list, files and rule`);
  }
  if ("list" in source) {
    if (typeof source.list !== "string" || !/^[\w-]+$/u.test(source.list)) {
      throw new Wrong(
        `${where}: list must be a name of letters, digits, _ and -`,
      );
    }
  } else if ("files" in source) {
    if (!isWebAddress(source.files) || !source.files.endsWith("/")) {
      throw new Wrong(`${where}: files must be a web address that ends in /`);
    }
    const { characters } = source;
    if (
      typeof characters !== "number" ||
      !Number.isInteger(characters) ||
      characters < 1
    ) {
      throw new Wrong(`${where}: characters must be a number, 1 or more`);
    }
  } else {
    const { rule } = source;
    if (typeof rule !== "string" || rule.split("{code}").length !== 2) {
      throw new Wrong(`${where}: rule must have {code} in it, once`);
    }
    const [a, b] = ["a", "b"].map((code) => rule.replace("{code}", code));
    if (
      !isWebAddress(a) ||
      !isWebAddress(b) ||
      new URL(a).origin !== new URL(b).origin
    ) {
      throw new Wrong(
        `${where}: rule must be a web address with {code} behind its site`,
      );
    }
  }
}

/** The settings, or what is wrong with them. */
export function checkSettings(value: unknown): Settings {
  const settings = fields(value, "resolver.json", ["names", "receive"]);
  if (!isFields(settings.names) || Object.keys(settings.names).length === 0) {
    throw new Wrong("resolver.json: names must hold at least one name");
  }
  const lists = new Set<unknown>();
  for (const [host, given] of Object.entries(settings.names)) {
    const name = fields(given, host, [
      "find",
      "languages",
      "ark",
      "arkOnly",
      "slashesFor",
    ]);
    if (host !== host.toLowerCase() || /[/:\s]/u.test(host)) {
      throw new Wrong(
        `${host} is not a name: lower case, without https:// or a port`,
      );
    }
    const { languages, find, ark, arkOnly, slashesFor } = name;
    if (
      !Array.isArray(languages) ||
      languages.length === 0 ||
      !languages.every(
        (one) => typeof one === "string" && /^[a-z]{2,3}$/u.test(one),
      )
    ) {
      throw new Wrong(
        `${host}: languages must hold at least one, such as "en"`,
      );
    }
    if (!Array.isArray(find) || find.length === 0) {
      throw new Wrong(`${host}: find must say where to look`);
    }
    for (const source of find as unknown[]) {
      checkSource(source, `${host}, find`);
      lists.add((source as Fields).list);
    }
    if (ark !== undefined && (typeof ark !== "string" || !/^\w+$/u.test(ark))) {
      throw new Wrong(`${host}: ark must be the number of its ARKs, in quotes`);
    }
    if (arkOnly !== undefined && typeof arkOnly !== "boolean") {
      throw new Wrong(`${host}: arkOnly must be true or false`);
    }
    if (arkOnly === true && ark === undefined) {
      throw new Wrong(`${host}: arkOnly needs the number of its ARKs in ark`);
    }
    if (
      slashesFor !== undefined &&
      (!isWords(slashesFor) || slashesFor.includes("/"))
    ) {
      throw new Wrong(`${host}: slashesFor must be how those codes start`);
    }
  }
  if (settings.receive !== undefined) {
    if (!isFields(settings.receive)) {
      throw new Wrong("resolver.json: receive is not an object");
    }
    for (const [list, given] of Object.entries(settings.receive)) {
      const { keySha256 } = fields(given, `receive, ${list}`, ["keySha256"]);
      if (typeof keySha256 !== "string" || !/^[0-9a-f]{64}$/u.test(keySha256)) {
        throw new Wrong(
          `receive, ${list}: keySha256 must be the SHA-256 of its key, 64 characters`,
        );
      }
      if (!lists.has(list)) {
        throw new Wrong(`receive, ${list}: no name looks in a list ${list}`);
      }
    }
  }
  return settings as unknown as Settings;
}

function checkEntry(value: unknown, position: number): Entry {
  const code = isFields(value) ? value.code : undefined;
  if (!isWords(code)) {
    throw new Wrong(`entry ${String(position)} has no code`);
  }
  const entry = fields(value, `the entry ${code}`, [
    "code",
    "to",
    "state",
    "about",
    "add",
    "preview",
  ]);
  const { state, to } = entry;
  if (state !== undefined && state !== "registered" && state !== "withdrawn") {
    throw new Wrong(
      `the entry ${code}: state is registered, withdrawn or left out`,
    );
  }
  if (to !== undefined && !Array.isArray(to)) {
    throw new Wrong(`the entry ${code}: to must be a list of addresses`);
  }
  const places = (to ?? []) as unknown[];
  if (places.length === 0 && state === undefined) {
    throw new Wrong(`the entry ${code} has no address`);
  }
  const seen = new Set<string>();
  for (const given of places) {
    const place = fields(given, `an address of ${code}`, [
      "address",
      "language",
      "type",
    ]);
    if (!isWebAddress(place.address)) {
      throw new Wrong(
        `the entry ${code}: ${String(place.address)} is not a web address`,
      );
    }
    for (const name of ["language", "type"]) {
      if (place[name] !== undefined && !isWords(place[name])) {
        throw new Wrong(`the entry ${code}: ${name} must be text`);
      }
    }
    const kind = JSON.stringify([place.language, place.type]);
    if (seen.has(kind)) {
      throw new Wrong(
        `the code ${code} has two addresses for the same language and type`,
      );
    }
    seen.add(kind);
  }
  if (entry.about !== undefined) {
    const about = fields(entry.about, `about, of ${code}`, [
      "title",
      "authors",
      "date",
      "newer",
    ]);
    for (const name of ["title", "date", "newer"]) {
      if (about[name] !== undefined && !isWords(about[name])) {
        throw new Wrong(`the entry ${code}: ${name} must be text`);
      }
    }
    if (
      about.authors !== undefined &&
      (!Array.isArray(about.authors) || !about.authors.every(isWords))
    ) {
      throw new Wrong(`the entry ${code}: authors must be a list of names`);
    }
  }
  if (
    entry.add !== undefined &&
    (!isFields(entry.add) || !Object.values(entry.add).every(isWords))
  ) {
    throw new Wrong(`the entry ${code}: add must hold words with their values`);
  }
  if (entry.preview !== undefined) {
    const preview = fields(entry.preview, `the preview of ${code}`, [
      "title",
      "text",
      "image",
    ]);
    if (!isWords(preview.title)) {
      throw new Wrong(`the preview of ${code} has no title`);
    }
    if (preview.text !== undefined && typeof preview.text !== "string") {
      throw new Wrong(`the preview of ${code}: text must be text`);
    }
    if (preview.image !== undefined && !isWebAddress(preview.image)) {
      throw new Wrong(`the preview of ${code}: image must be a web address`);
    }
  }
  return entry as unknown as Entry;
}

/** A list, or what is wrong with it. With ARKs in it, hyphens do not make another code. */
export function checkList(value: unknown, ark: boolean): List {
  const list = fields(value, "the list", ["permanent", "entries"]);
  if (list.permanent !== undefined && typeof list.permanent !== "boolean") {
    throw new Wrong("the list: permanent must be true or false");
  }
  if (!Array.isArray(list.entries)) {
    throw new Wrong("the list has no entries");
  }
  const key = keyFor(ark);
  const seen = new Map<string, string>();
  for (const [i, given] of (list.entries as unknown[]).entries()) {
    const { code } = checkEntry(given, i + 1);
    const known = key(code);
    if (known === "") {
      throw new Wrong(`the code ${code} is nothing but hyphens`);
    }
    const before = seen.get(known);
    if (before === code) throw new Wrong(`the code ${code} occurs twice`);
    if (before !== undefined) {
      throw new Wrong(
        `the code ${code} is the same ARK as ${before}: hyphens have no meaning in it`,
      );
    }
    seen.set(known, code);
  }
  return list as unknown as List;
}

/** May this list, sent in, take the place of the one that is there? */
export function checkReplaces(
  next: List,
  there: List | null,
  ark: boolean,
): void {
  if (next.entries.length === 0) throw new Wrong("the list is empty");
  if (there?.permanent !== true) return;
  if (next.permanent !== true) {
    throw new Wrong("the list was permanent and has to stay so");
  }
  const key = keyFor(ark);
  const kept = new Set(
    next.entries
      .filter((entry) => entry.state !== "registered")
      .map((entry) => key(entry.code)),
  );
  const lost = there.entries.find(
    (entry) => entry.state !== "registered" && !kept.has(key(entry.code)),
  );
  if (lost !== undefined) {
    throw new Wrong(
      `the code ${lost.code} was public and is not any more; in a permanent list it may only be withdrawn`,
    );
  }
}
