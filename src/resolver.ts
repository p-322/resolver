// The settings and lists this program reads, and what it starts with.

/** Where a name looks for a code, in the order given. */
export type Source =
  /** A list by its name: lists/<name>.json or lists/<name>.csv, or sent in. */
  | { list: string }
  /** A large list that never changes, cut into files at this address by the first characters of
   * the code: <files><those characters>.json, each { "<code>": "<address>" }. */
  | { files: string; characters: number }
  /** Every code: this address, with {code} replaced. */
  | { rule: string };

export interface Name {
  find: Source[];
  /** The languages this name has addresses and pages in; the first when a visitor asks for none. */
  languages: string[];
  /** The number of this name's ARKs. */
  ark?: string;
  /** Answer only codes written as an ARK. */
  arkOnly?: boolean;
  /** Codes that start with this and a colon may be written with slashes: a/b/1 for a:b:1. */
  slashesFor?: string;
}

export interface Settings {
  names: Record<string, Name>;
  /** The lists another program may send in, each with the SHA-256 of its key, in hexadecimal. */
  receive?: Record<string, { keySha256: string }>;
}

/** One line of a list. In a CSV file: the columns code, address and, if wanted, language. */
export interface Entry {
  code: string;
  to?: { address: string; language?: string; type?: string }[];
  /** Left out: it leads to its address. */
  state?: "registered" | "withdrawn";
  about?: {
    title?: string;
    authors?: string[];
    date?: string;
    /** The code of the version that came after this one. */
    newer?: string;
  };
  /** Words added behind the address, unless the visitor's own address has them already. */
  add?: Record<string, string>;
  /** What a preview service, such as LinkedIn's, is shown. */
  preview?: { title: string; text?: string; image?: string };
}

export interface List {
  /** A code that led somewhere stays in the list. */
  permanent?: boolean;
  entries: Entry[];
}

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

/** Start with the folder that holds resolver.json and lists/. */
export async function startResolver(_options: {
  folder: string;
  listen: Listen;
  /** A second entrance, for lists. It must not be reachable from the internet. */
  receive?: Listen;
  /** Gets one line per answer. */
  log?: (line: string) => void;
}): Promise<Resolver> {
  throw new Error("not written yet");
}
