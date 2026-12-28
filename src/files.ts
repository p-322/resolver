// A large list that never changes, cut into files at a web address by the first characters of a
// code. The files used last are kept in memory.
import { isWebAddress } from "./check.ts";
import { keyFor } from "./spelling.ts";

/** The files are there, but not now. */
export class Unreachable extends Error {}

const TIMEOUT_MS = 5000;
/** How many files are kept in memory. */
const KEPT = 64;

/** Null for one ARK that is written in two ways, each with an address of its own. */
type Addresses = Map<string, string | null>;

async function load(
  url: string,
  key: (code: string) => string,
): Promise<Addresses> {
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
  const addresses: Addresses = new Map();
  for (const [code, address] of Object.entries(content)) {
    if (!isWebAddress(address)) continue;
    const known = key(code);
    const before = addresses.get(known);
    addresses.set(
      known,
      before === undefined || before === address ? address : null,
    );
  }
  return addresses;
}

export interface Files {
  /** The address of a code, or undefined; throws Unreachable. */
  find: (code: string) => Promise<string | undefined>;
}

/** With ARKs in them, hyphens do not count: not in a code, and not in what a file is called. */
export function openFiles(
  address: string,
  characters: number,
  ark: boolean,
): Files {
  const key = keyFor(ark);
  const loaded = new Map<string, Promise<Addresses>>();
  const pattern = new RegExp(`^[A-Za-z0-9]{${String(characters)}}`, "u");
  return {
    find: async (code) => {
      const known = key(code);
      const start = pattern.exec(known)?.[0];
      if (start === undefined) return undefined;
      const url = `${address}${start}.json`;
      const file = loaded.get(start) ?? load(url, key);
      // Last used, last in the row.
      loaded.delete(start);
      loaded.set(start, file);
      const oldest = loaded.keys().next().value;
      if (loaded.size > KEPT && oldest !== undefined) loaded.delete(oldest);
      let found: string | null | undefined;
      try {
        found = (await file).get(known);
      } catch (error: unknown) {
        if (loaded.get(start) === file) loaded.delete(start);
        throw error;
      }
      if (found === null) {
        throw new Unreachable(`${url} has two addresses for the ARK ${known}`);
      }
      return found;
    },
  };
}
