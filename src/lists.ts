// The lists: kept by hand in lists/, or sent in and written down in received/, so that they are
// there after a restart.
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { checkList, checkReplaces, Wrong } from "./check.ts";
import { listFromSheet } from "./sheet.ts";
import type { Entry, List, Settings } from "./types.ts";

export interface Lists {
  find: (list: string, code: string) => Entry | undefined;
  /** What a sender may know of its list. */
  about: (list: string) => { entries: number; sha256: string | null };
  /** Use this list from now on, or throw Wrong and keep the one there is. */
  receive: (list: string, body: string) => Promise<void>;
}

interface Kept {
  list: List | null;
  entries: Map<string, Entry>;
  sha256: string | null;
}

const NOTHING: Kept = { list: null, entries: new Map(), sha256: null };

const kept = (list: List, body: string): Kept => ({
  list,
  entries: new Map(list.entries.map((entry) => [entry.code, entry])),
  sha256: createHash("sha256").update(body).digest("hex"),
});

export function parseJson(body: string): unknown {
  try {
    return JSON.parse(body) as unknown;
  } catch (error: unknown) {
    throw new Wrong(`this is not JSON: ${(error as Error).message}`);
  }
}

/** A file's text, or null when there is no such file. */
async function textOf(path: string): Promise<string | null> {
  try {
    return await readFile(path, "utf8");
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** Say where it is wrong too. */
function inFile<T>(file: string, read: () => T): T {
  try {
    return read();
  } catch (error: unknown) {
    if (error instanceof Wrong) throw new Wrong(`${file}: ${error.message}`);
    throw error;
  }
}

async function byHand(folder: string, name: string): Promise<Kept> {
  const json = await textOf(join(folder, "lists", `${name}.json`));
  const sheet = await textOf(join(folder, "lists", `${name}.csv`));
  if (json !== null && sheet !== null) {
    throw new Wrong(`lists/${name} is there as .json and as .csv; keep one`);
  }
  if (json !== null) {
    return inFile(`lists/${name}.json`, () =>
      kept(checkList(parseJson(json)), json),
    );
  }
  if (sheet !== null) {
    return inFile(`lists/${name}.csv`, () =>
      kept(checkList(listFromSheet(sheet)), sheet),
    );
  }
  throw new Wrong(`there is no lists/${name}.json or lists/${name}.csv`);
}

export async function openLists(
  folder: string,
  settings: Settings,
): Promise<Lists> {
  const received = join(folder, "received");
  const all = new Map<string, Kept>();
  for (const { find } of Object.values(settings.names)) {
    for (const source of find) {
      if (!("list" in source) || all.has(source.list)) continue;
      const name = source.list;
      if (settings.receive?.[name] === undefined) {
        all.set(name, await byHand(folder, name));
        continue;
      }
      const body = await textOf(join(received, `${name}.json`));
      all.set(
        name,
        body === null
          ? NOTHING
          : inFile(`received/${name}.json`, () =>
              kept(checkList(parseJson(body)), body),
            ),
      );
    }
  }
  // One after the other: each is compared with the one before it.
  let last: Promise<void> = Promise.resolve();

  return {
    find: (list, code) => all.get(list)?.entries.get(code),
    about: (list) => {
      const { entries, sha256 } = all.get(list) ?? NOTHING;
      return { entries: entries.size, sha256 };
    },
    receive: (list, body) => {
      const taking = last.then(async () => {
        const next = checkList(parseJson(body));
        checkReplaces(next, all.get(list)?.list ?? null);
        // Whole under another name first, so a stop halfway leaves the one there was.
        const path = join(received, `${list}.json`);
        await mkdir(received, { recursive: true });
        await writeFile(`${path}.new`, body);
        await rename(`${path}.new`, path);
        all.set(list, kept(next, body));
      });
      last = taking.catch(() => undefined);
      return taking;
    },
  };
}
