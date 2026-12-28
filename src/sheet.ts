// A list saved from a spreadsheet as CSV: a line per address, with the columns code, address and, if
// wanted, language. Excel writes semicolons where a comma stands in numbers, and starts the file
// with a character nobody sees.
import { Wrong } from "./check.ts";
import type { Entry, List } from "./types.ts";

function linesOf(text: string, separator: string): string[][] {
  const lines: string[][] = [];
  let line: string[] = [];
  let cell = "";
  let quoted = false;
  const endLine = (): void => {
    line.push(cell);
    lines.push(line);
    line = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i += 1) {
    const character = text.charAt(i);
    if (quoted) {
      if (character !== '"') cell += character;
      else if (text.charAt(i + 1) === '"') {
        cell += '"';
        i += 1;
      } else quoted = false;
    } else if (character === '"') quoted = true;
    else if (character === separator) {
      line.push(cell);
      cell = "";
    } else if (character === "\n") endLine();
    else if (character !== "\r") cell += character;
  }
  if (quoted) throw new Wrong("a quote is opened and not closed");
  endLine();
  return lines.map((cells) => cells.map((one) => one.trim()));
}

const COLUMNS = ["code", "address", "language"];

export function listFromSheet(content: string): List {
  const text = content.replace(/^\uFEFF/u, "");
  const head = text.split("\n", 1)[0] ?? "";
  const [columns = [], ...lines] = linesOf(
    text,
    head.includes(";") ? ";" : ",",
  );
  const names = columns.map((name) => name.toLowerCase());
  const strange = names.find((name) => !COLUMNS.includes(name));
  if (strange !== undefined) {
    throw new Wrong(
      `the column "${strange}" does not exist; it can have ${COLUMNS.join(", ")}`,
    );
  }
  for (const name of ["code", "address"]) {
    if (!names.includes(name)) throw new Wrong(`there is no column ${name}`);
  }
  const entries = new Map<string, Entry & { to: { address: string }[] }>();
  for (const [i, cells] of lines.entries()) {
    if (cells.every((cell) => cell === "")) continue;
    const value = (name: string): string => cells[names.indexOf(name)] ?? "";
    const code = value("code");
    if (code === "") throw new Wrong(`line ${String(i + 2)} has no code`);
    const entry = entries.get(code) ?? { code, to: [] };
    const language = value("language");
    entry.to.push({
      address: value("address"),
      ...(language === "" ? {} : { language }),
    });
    entries.set(code, entry);
  }
  return { entries: [...entries.values()] };
}
