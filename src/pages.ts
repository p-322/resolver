// The few pages a visitor may see instead of being sent on.
import type { Entry } from "./types.ts";

const escape = (text: string): string =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const TEXTS = {
  en: {
    registered: [
      "Registered, not public yet",
      "This code is registered. What it leads to is not public yet.",
    ],
    withdrawn: ["Withdrawn", "What this code led to has been withdrawn."],
    unknown: [
      "We don’t know this code here",
      "It may contain a typing error, or belong to something that is not public.",
    ],
    unreachable: [
      "Try again later",
      "We cannot look up this code at the moment.",
    ],
  },
  nl: {
    registered: [
      "Geregistreerd, nog niet openbaar",
      "Deze code is geregistreerd. Waar die naartoe leidt, is nog niet openbaar.",
    ],
    withdrawn: [
      "Ingetrokken",
      "Waar deze code naartoe leidde, is ingetrokken.",
    ],
    unknown: [
      "We kennen deze code hier niet",
      "Misschien bevat die een typefout, of hoort die bij iets wat niet openbaar is.",
    ],
    unreachable: [
      "Probeer het later nog eens",
      "We kunnen deze code op dit moment niet opzoeken.",
    ],
  },
} as const;

export type PageLanguage = keyof typeof TEXTS;
export const PAGE_LANGUAGES = Object.keys(TEXTS) as PageLanguage[];
export type PageKind = keyof (typeof TEXTS)["en"];

export function page(
  kind: PageKind,
  language: PageLanguage,
  code: string,
): string {
  const [title, text] = TEXTS[language][kind];
  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escape(title)}</title>
<style>
body { max-width: 36rem; margin: 4rem auto; padding: 0 1rem; font: 1.125rem/1.5 system-ui, sans-serif; }
code { overflow-wrap: anywhere; }
</style>
</head>
<body>
<main>
<h1>${escape(title)}</h1>
<p>${escape(text)}</p>${code === "" ? "" : `\n<p><code>${escape(code)}</code></p>`}
</main>
</body>
</html>
`;
}

/** What a preview service reads. A person is sent on and never sees it. */
export function previewPage(
  preview: NonNullable<Entry["preview"]>,
  own: string,
  destination: string,
): string {
  const meta = (attribute: string, name: string, value = ""): string =>
    value === ""
      ? ""
      : `<meta ${attribute}="${name}" content="${escape(value)}">\n`;
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>${escape(preview.title)}</title>
${meta("property", "og:title", preview.title)}${meta("property", "og:description", preview.text)}${meta("property", "og:type", "article")}${meta("property", "og:url", own)}${meta("property", "og:image", preview.image)}${meta("name", "twitter:card", "summary_large_image")}${meta("name", "twitter:title", preview.title)}${meta("name", "twitter:description", preview.text)}${meta("name", "twitter:image", preview.image)}<link rel="canonical" href="${escape(own)}">
</head>
<body><a href="${escape(destination)}">${escape(preview.title)}</a></body>
</html>
`;
}

/** What a code is, a line for each thing that is known. */
export function infoText(entry: Entry): string {
  const { title, authors, date, newer } = entry.about ?? {};
  const lines: [string, string | undefined][] = [
    ["code", entry.code],
    ["title", title],
    ["authors", authors?.join("; ")],
    ["date", date],
    ["newer version", newer],
    ...(entry.to ?? []).map(({ address, language, type }): [string, string] => [
      `address${language === undefined && type === undefined ? "" : ` (${[language, type].filter((one) => one !== undefined).join(", ")})`}`,
      address,
    ]),
  ];
  return lines
    .filter(([, value]) => value !== undefined)
    .map(([what, value]) => `${what}: ${value ?? ""}\n`)
    .join("");
}

export const infoJson = (entry: Entry): string =>
  JSON.stringify({ code: entry.code, ...entry.about, to: entry.to });
