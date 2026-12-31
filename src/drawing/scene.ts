import { uid } from "../model";
export type Point = { x: number; y: number };
export type RefKind = "task" | "note" | "schedule";
export type Kind =
  | RefKind
  | "rect"
  | "ellipse"
  | "diamond"
  | "arrow"
  | "line"
  | "pen"
  | "image"
  | "text";
export type Shape = Point & {
  id: string;
  kind: Kind;
  w: number;
  h: number;
  color?: string;
  value?: string;
  points?: number[][];
  from?: string;
  to?: string;
};
export type View = Point & { z: number };
export type Scene = { view: View; items: Shape[] };
export const clamp = (z: number) => Math.max(0.08, Math.min(8, z));
export const raster =
  /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/;
const valid = (a: Shape) =>
  a &&
  typeof a.id === "string" &&
  [
    "task",
    "note",
    "schedule",
    "rect",
    "ellipse",
    "diamond",
    "arrow",
    "line",
    "pen",
    "image",
    "text",
  ].includes(a.kind) &&
  [a.x, a.y, a.w, a.h].every(Number.isFinite) &&
  (!a.color || /^#[a-f0-9]{6}$/i.test(a.color)) &&
  (a.value === undefined || typeof a.value === "string") &&
  (a.kind !== "image" || raster.test(a.value || "")) &&
  (a.kind !== "pen" ||
    (Array.isArray(a.points) &&
      a.points.every(
        (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite),
      )));
export function read(scene: unknown): Scene {
  const s = scene as Scene,
    v = s?.view;
  return {
    view:
      v && [v.x, v.y, v.z].every(Number.isFinite)
        ? { x: v.x, y: v.y, z: clamp(v.z) }
        : { x: 0, y: 0, z: 1 },
    items: Array.isArray(s?.items) ? s.items.filter(valid) : [],
  };
}
export function insertReference(
  scene: unknown,
  kind: RefKind,
  id: string,
): unknown {
  const { view, items } = read(scene),
    w = 230 / view.z,
    h = 88 / view.z;
  let x = view.x - w / 2,
    y = view.y - h / 2;
  for (
    let i = 0;
    i < 6 &&
    items.some(
      (a) => Math.abs(a.x - x) < w * 0.05 && Math.abs(a.y - y) < h * 0.12,
    );
    i++
  ) {
    x += w * 0.1;
    y += h * 0.23;
  }
  return {
    view,
    items: [...items, { x, y, w, h, id: uid(), kind, value: id }],
  };
}
export function bounds(a: Shape) {
  return {
    x: Math.min(a.x, a.x + a.w),
    y: Math.min(a.y, a.y + a.h),
    w: Math.abs(a.w),
    h: Math.abs(a.h),
  };
}
const center = (s: Shape) => ({ x: s.x + s.w / 2, y: s.y + s.h / 2 });
function edge(s: Shape, p: Point) {
  const c = center(s),
    dx = p.x - c.x,
    dy = p.y - c.y,
    x = (Math.abs(dx) * 2) / Math.max(1, s.w),
    y = (Math.abs(dy) * 2) / Math.max(1, s.h);
  const k =
    (s.kind === "ellipse"
      ? Math.hypot(x, y)
      : s.kind === "diamond"
        ? x + y
        : Math.max(x, y)) || 1;
  return { x: c.x + dx / k, y: c.y + dy / k };
}
export function connect(items: Shape[]) {
  const map = new Map(items.map((a) => [a.id, a]));
  return items.map((a) => {
    if (!isConnector(a.kind) || (!a.from && !a.to)) return a;
    const source = map.get(a.from || ""),
      target = map.get(a.to || "");
    const end = { x: a.x + a.w, y: a.y + a.h };
    const p = source ? edge(source, target ? center(target) : end) : a,
      q = target ? edge(target, source ? center(source) : a) : end;
    return {
      ...a,
      x: p.x,
      y: p.y,
      w: q.x - p.x,
      h: q.y - p.y,
      from: source?.id,
      to: target?.id,
    };
  });
}

export const isConnector = (kind: string) =>
  kind === "arrow" || kind === "line";
export const isFrame = (kind: string) =>
  ["rect", "ellipse", "diamond"].includes(kind);
