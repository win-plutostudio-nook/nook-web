import type { Note } from "./model";
import { pick } from "./i18n";

// Fences, rules, setext underlines and table dividers carry no words.
const fence = /^\s*(?:```|~~~)/;
const rule = /^\s*(?:(?:[-*_]\s*){3,}|=+\s*)$/;
const divider = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

const cells = (row: string) =>
  (row.match(/(?:\\.|[^|\\])+/g) ?? [])
    .map((cell) => cell.trim())
    .filter(Boolean)
    .join(" · ");

function clean(line: string) {
  // Pasted data on one endless line isn't worth parsing.
  if (line.length > 5000) return line.trim();
  const text = line
    .replace(/^\s*(?:>\s?)+/, "")
    .replace(/^\s*(?:[-*+]|\d{1,3}[.)])\s+/, "")
    .replace(/^\s*\[[ xX]\]\s+/, "")
    .replace(/^\s*#{1,6}\s+/, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<((?:https?|mailto):[^>\s]+)>/gi, "$1")
    .replace(/<\/?[a-z][^>]*>/gi, "");
  const strong = /(\*\*|__|~~|`+)(?=\S)(.*?\S)\1/g;
  return text
    .replace(strong, "$2")
    .replace(strong, "$2")
    .replace(/(^|[^\w*])\*(?=\S)([^*]+)\*(?!\w)/g, "$1$2")
    .replace(/(^|[^\w_])_(?=\S)([^_]+)_(?!\w)/g, "$1$2")
    .replace(/\\([\\`*_{}[\]()#+\-.!|>~])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** The words of a Markdown body, line by line, without its markup. */
function* words(body: string) {
  const rows = body.split("\n");
  let table = false;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (fence.test(row) || rule.test(row) || divider.test(row)) continue;
    table =
      row.includes("|") &&
      (table || /^\s*\|/.test(row) || divider.test(rows[i + 1] ?? ""));
    const text = clean(table ? cells(row) : row);
    if (text) yield text;
  }
}

type Digest = { name: string; brief: string };
const known = new WeakMap<Note, Digest>();

/** A one-line name and what follows it, for a note with or without a title. */
export function digest(note: Note): Digest {
  let found = known.get(note);
  if (!found) {
    const lines: string[] = [];
    let size = 0;
    for (const line of words(note.body)) {
      lines.push(line);
      size += line.length;
      if (lines.length > 1 && size > 240) break;
    }
    const name =
      note.title?.trim() || lines.shift() || note.files[0]?.name || "";
    found = {
      name: name.slice(0, 200),
      brief: lines.join(" ").slice(0, 200),
    };
    known.set(note, found);
  }
  return found.name ? found : { ...found, name: pick("随记", "Note") };
}

/** The brief, moved to the first match when the name doesn't already show it. */
export function excerpt(note: Note, needle: string) {
  const { name, brief } = digest(note);
  if (!needle) return brief;
  const at = name.toLowerCase().indexOf(needle);
  if (at >= 0 && at < 12) return brief;
  for (const line of words(note.body)) {
    const from = line.toLowerCase().indexOf(needle);
    if (from >= 0)
      return (from > 12 ? "…" + line.slice(from - 8) : line).slice(0, 200);
  }
  const file = note.files.find((f) => f.name.toLowerCase().includes(needle));
  return file && file.name !== name ? file.name : brief;
}
