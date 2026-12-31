import { isFrame, type Shape } from "./scene";

export const handwriting = "'Excalifont','Xiaolai',cursive";
let context: CanvasRenderingContext2D | null;
export function measurer(font: string) {
  const ctx = (context ??= document.createElement("canvas").getContext("2d")!);
  return (s: string) => {
    ctx.font = font;
    return ctx.measureText(s).width;
  };
}
const cjk = "\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef";
const tokens = new RegExp(`[${cjk}]|[^\\s${cjk}]+\\s*|\\s+`, "gu");
// Break between CJK characters or after spaces; split a word only when it alone overflows.
export function wrap(
  text: string,
  limit: number,
  measure: (s: string) => number,
) {
  const lines: string[] = [];
  let line = "";
  for (const token of text.match(tokens) ?? []) {
    if (line && measure((line + token).trimEnd()) > limit) {
      lines.push(line.trimEnd());
      line = "";
      if (!token.trim()) continue;
    }
    if (measure(token.trimEnd()) <= limit) {
      line += token;
      continue;
    }
    for (const ch of token) {
      if (line && measure(line + ch) > limit) {
        lines.push(line);
        line = "";
      }
      line += ch;
    }
  }
  lines.push(line.trimEnd());
  return lines;
}
export function layout(a: Shape, value = a.value || "") {
  const free = a.kind === "text";
  const size = free ? a.h / ((a.value || "").split("\n").length * 1.35) : 24;
  const measure = measurer(size + "px " + handwriting);
  // Inscribe a rectangular text area in the outline, with room for the stroke.
  const ratio =
    a.kind === "diamond" ? 0.5 : a.kind === "ellipse" ? Math.SQRT1_2 : 1;
  const frame = isFrame(a.kind);
  const limit = frame ? Math.max(32, Math.floor(a.w * ratio - 20)) : Infinity;
  const lines: string[] = [];
  for (const paragraph of value.split("\n")) {
    if (!frame) {
      lines.push(paragraph);
      continue;
    }
    lines.push(...wrap(paragraph, limit, measure));
  }
  const width = Math.ceil(lines.reduce((w, s) => Math.max(w, measure(s)), 0));
  const height = lines.length * size * 1.35;
  let shape: Shape = { ...a, value: value.trim() ? value : undefined };
  if (free) shape = { ...shape, w: Math.max(width, 12), h: height };
  if (frame && value.trim()) {
    const w = Math.max(a.w, Math.ceil((Math.max(width, 32) + 20) / ratio));
    const h = Math.max(a.h, Math.ceil((height + 16) / ratio));
    shape = { ...shape, x: a.x + (a.w - w) / 2, y: a.y + (a.h - h) / 2, w, h };
  }
  return {
    shape,
    lines,
    size,
    width,
    height,
    inputWidth: frame ? limit : Math.max(12, width + 3),
  };
}
