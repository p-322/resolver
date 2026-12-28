// When are two ways to write a code the same code? In an ARK a hyphen has no meaning: it is there to
// make reading easier, or was left behind where a line was broken.
// https://datatracker.ietf.org/doc/html/draft-kunze-ark-44#section-3.1

/** Hyphens, the dashes a text may have made of them (U+2010 to U+2015 and the minus), and spaces. */
const NO_MEANING = /[-\u2010-\u2015\u2212\s]+/gu;

/** What an ARK, or a part of one, is known by. Capitals in a code do count. */
export const arkKey = (written: string): string =>
  written.replace(NO_MEANING, "");

/** What a code is known by: under a name with ARKs its key, elsewhere the code as it is written. */
export const keyFor = (ark: boolean): ((code: string) => string) =>
  ark ? arkKey : (code) => code;
