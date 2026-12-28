// A large list that never changes, cut into files at a web address by the first characters of a
// code. The files used last are kept in memory.
import { isWebAddress } from "./check.ts";

/** The files are there, but not now. */
export class Unreachable extends Error {}

const TIMEOUT_MS = 5000;
/** How many files are kept in memory. */
const KEPT = 64;

type Addresses = Map<string, string>;

async function load(url: string): Promise<Addresses> {
  let answer: Response;
  let content: unknown;
  try {
    answer = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    // No code starts with these characters.
    if (answer.status === 404) return new Map();
    if (!answer.ok) throw new Error(`answered ${String(answer.status)}`);
    content = await answer.json();
  } catch (error: unknown) {
    throw new Unreachable(`${url}: ${(error as Error).message}`);
  }
  if (typeof content !== "object" || content === null) {
    throw new Unreachable(`${url} is not a list`);
  }
  return new Map(
    Object.entries(content).filter((pair): pair is [string, string] =>
      isWebAddress(pair[1]),
    ),
  );
}

export interface Files {
  /** The address of a code, or undefined; throws Unreachable. */
  find: (code: string) => Promise<string | undefined>;
}

export function openFiles(address: string, characters: number): Files {
  const loaded = new Map<string, Promise<Addresses>>();
  const pattern = new RegExp(`^[A-Za-z0-9]{${String(characters)}}`, "u");
  return {
    find: async (code) => {
      const start = pattern.exec(code)?.[0];
      if (start === undefined) return undefined;
      const file = loaded.get(start) ?? load(`${address}${start}.json`);
      // Last used, last in the row.
      loaded.delete(start);
      loaded.set(start, file);
      const oldest = loaded.keys().next().value;
      if (loaded.size > KEPT && oldest !== undefined) loaded.delete(oldest);
      try {
        return (await file).get(code);
      } catch (error: unknown) {
        if (loaded.get(start) === file) loaded.delete(start);
        throw error;
      }
    },
  };
}
