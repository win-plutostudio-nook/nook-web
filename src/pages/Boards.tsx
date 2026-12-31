import {
  ArrowLeft,
  Maximize,
  Minus,
  Plus,
  Presentation,
  Search,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { useApp, useRows } from "../app";
import {
  bounds,
  clamp,
  connect,
  read,
  type Shape,
  type View,
} from "../drawing/scene";
import { Mark } from "../drawing/Mark";
import { handwriting } from "../drawing/label";
import { pick } from "../i18n";
import {
  localDay,
  monthDay,
  time,
  type Board,
  type Note,
  type ScheduleEntry,
  type Task,
} from "../model";
import { go } from "../nav";
import { digest } from "../noteDigest";
import { currentSlot } from "../planner";
import { live } from "../rows";
import { Quiet } from "../ui";
import { dayLabel } from "../when";

function frame(items: Shape[]) {
  if (!items.length) return { x: 0, y: 0, w: 400, h: 260 };
  const boxes = items.map((a) => {
    if (a.kind !== "pen") return bounds(a);
    const xs = a.points!.map((p) => p[0]);
    const ys = a.points!.map((p) => p[1]);
    const [x, y] = [
      xs.reduce((m, n) => Math.min(m, n), 0),
      ys.reduce((m, n) => Math.min(m, n), 0),
    ];
    return {
      x: a.x + x,
      y: a.y + y,
      w: xs.reduce((m, n) => Math.max(m, n), 0) - x,
      h: ys.reduce((m, n) => Math.max(m, n), 0) - y,
    };
  });
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    w: Math.max(...boxes.map((b) => b.x + b.w)) - x,
    h: Math.max(...boxes.map((b) => b.y + b.h)) - y,
  };
}
function useFont() {
  const [loaded, count] = useState(0);
  useEffect(() => {
    // Characters arrive in slices, as the board turns out to need them.
    const more = () => count((n) => n + 1);
    document.fonts.addEventListener("loadingdone", more);
    document.fonts.load("24px " + handwriting, "N间").then(more, () => {});
    return () => document.fonts.removeEventListener("loadingdone", more);
  }, []);
  return loaded;
}
function Marks({ items, font }: { items: Shape[]; font: number }) {
  const { now } = useApp();
  const tasks = useRows<Task>("tasks");
  const notes = useRows<Note>("notes");
  const entries = useRows<ScheduleEntry>("schedule");
  return items.map((a) => {
    const t =
      a.kind === "task" ? live(tasks).find((x) => x.id === a.value) : undefined;
    const n =
      a.kind === "note" ? live(notes).find((x) => x.id === a.value) : undefined;
    const s =
      a.kind === "schedule"
        ? live(entries).find((x) => x.id === a.value)
        : undefined;
    const slot = s && currentSlot(s);
    return (
      <Mark
        key={a.id + font}
        a={a}
        label={
          t?.title ??
          (n &&
            (n.title
              ? digest(n).name
              : (digest(n).name + " " + digest(n).brief).trim())) ??
          slot?.title
        }
        tag={
          a.kind === "task"
            ? pick("任务", "Task")
            : a.kind === "note"
              ? pick("随记", "Note")
              : slot &&
                [
                  s.kind === "event"
                    ? pick("日程", "Event")
                    : pick("提醒", "Reminder"),
                  dayLabel(slot.day, now),
                  slot.time,
                ]
                  .filter(Boolean)
                  .join(" ")
        }
        done={t?.stage === "done" || !!s?.completed}
      />
    );
  });
}

export default function Boards({ id }: { id?: string }) {
  const { now } = useApp();
  const rows = useRows<Board>("boards");
  const boards = useMemo(
    () => live(rows).sort((a, b) => b.updated - a.updated),
    [rows],
  );
  const [query, setQuery] = useState("");
  const open = boards.find((b) => b.id === id);
  if (open) return <Canvas key={open.id} b={open} />;
  const shown = boards.filter((b) =>
    b.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <div className="page">
      <header className="page-head">
        <h1>{pick("白板", "Whiteboard")}</h1>
        {boards.length > 6 && (
          <label className="find">
            <Search size={16} aria-hidden />
            <input
              type="search"
              aria-label={pick("搜索白板", "Search whiteboards")}
              placeholder={pick("搜索", "Search")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                className="icon"
                aria-label={pick("清除", "Clear")}
                onClick={() => setQuery("")}
              >
                <X size={15} />
              </button>
            )}
          </label>
        )}
      </header>
      {!shown.length ? (
        <Quiet icon={<Presentation size={26} />}>
          {boards.length
            ? pick("没有匹配项", "No matches")
            : pick(
                "在桌面版画的白板会出现在这里",
                "Boards drawn in the desktop app appear here",
              )}
        </Quiet>
      ) : (
        <div className="scroll boards">
          {shown.map((b) => (
            <button
              key={b.id}
              className="board-card"
              onClick={() => go("boards", b.id)}
            >
              <Thumb b={b} />
              <span>{b.name}</span>
              <time>
                {localDay(b.updated) === localDay(now)
                  ? time(b.updated)
                  : monthDay(b.updated, now)}
              </time>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
function Thumb({ b }: { b: Board }) {
  const font = useFont();
  const items = useMemo(() => connect(read(b.scene).items), [b.scene]);
  const f = frame(items);
  return (
    <svg
      className="surface"
      viewBox={`${f.x - 24} ${f.y - 24} ${f.w + 48} ${f.h + 48}`}
      aria-hidden
    >
      <Marks items={items} font={font} />
    </svg>
  );
}

/** Look around, zoom, and follow the cards. Drawing stays on the desktop. */
function Canvas({ b }: { b: Board }) {
  const { open } = useApp();
  const font = useFont();
  const svg = useRef<SVGSVGElement>(null);
  const items = useMemo(() => connect(read(b.scene).items), [b.scene]);
  const [v, setView] = useState<View>();
  const [moving, setMoving] = useState(false);
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const tap = useRef({ x: 0, y: 0, far: false });
  function fit() {
    const el = svg.current!;
    const f = frame(items);
    setView({
      x: f.x + f.w / 2,
      y: f.y + f.h / 2,
      z: clamp(
        Math.min(
          1.5,
          (el.clientWidth - 48) / (f.w || 1),
          (el.clientHeight - 120) / (f.h || 1),
        ),
      ),
    });
  }
  useEffect(fit, []);
  const zoom = (k: number, cx?: number, cy?: number) =>
    setView((v) => {
      if (!v) return v;
      const r = svg.current!.getBoundingClientRect();
      const px = (cx ?? r.left + r.width / 2) - r.left - r.width / 2;
      const py = (cy ?? r.top + r.height / 2) - r.top - r.height / 2;
      const z = clamp(v.z * k);
      return { x: v.x + px / v.z - px / z, y: v.y + py / v.z - py / z, z };
    });
  useEffect(() => {
    const el = svg.current!;
    function wheel(e: WheelEvent) {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey || !e.deltaX)
        zoom(
          Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)),
          e.clientX,
          e.clientY,
        );
      else
        setView(
          (v) =>
            v && { ...v, x: v.x + e.deltaX / v.z, y: v.y + e.deltaY / v.z },
        );
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  function down(e: PointerEvent<SVGSVGElement>) {
    if (e.button > 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.current.size === 1)
      tap.current = { x: e.clientX, y: e.clientY, far: false };
    else tap.current.far = true;
    setMoving(true);
  }
  function motion(e: PointerEvent) {
    const all = touches.current;
    const old = all.get(e.pointerId);
    if (!old) return;
    const [a, c] = [...all.values()];
    all.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (Math.hypot(e.clientX - tap.current.x, e.clientY - tap.current.y) > 6)
      tap.current.far = true;
    if (all.size === 1) {
      setView(
        (v) =>
          v && {
            ...v,
            x: v.x - (e.clientX - old.x) / v.z,
            y: v.y - (e.clientY - old.y) / v.z,
          },
      );
    } else if (all.size === 2) {
      const [p, q] = [...all.values()];
      const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      const was = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 };
      setView(
        (v) =>
          v && {
            ...v,
            x: v.x - (mid.x - was.x) / v.z,
            y: v.y - (mid.y - was.y) / v.z,
          },
      );
      zoom(
        Math.hypot(p.x - q.x, p.y - q.y) /
          (Math.hypot(a.x - c.x, a.y - c.y) || 1),
        mid.x,
        mid.y,
      );
    }
  }
  function up(e: PointerEvent) {
    if (!touches.current.delete(e.pointerId)) return;
    if (touches.current.size) return;
    setMoving(false);
    if (tap.current.far || e.type !== "pointerup") return;
    const id = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest("[data-shape]")
      ?.getAttribute("data-shape");
    const a = items.find((x) => x.id === id);
    if (!a?.value) return;
    if (a.kind === "task") open({ kind: "task", id: a.value });
    if (a.kind === "schedule") open({ kind: "event", id: a.value });
    if (a.kind === "note") go("notes", a.value);
  }
  const grid = v ? 24 * v.z * 2 ** -Math.floor(Math.log2(v.z)) : 24;
  return (
    <div className="page">
      <header className="page-head">
        <button
          className="icon"
          aria-label={pick("全部白板", "All whiteboards")}
          onClick={() => go("boards", undefined, true)}
        >
          <ArrowLeft size={20} />
        </button>
        <h1>{b.name}</h1>
      </header>
      <div className="panel canvas">
        <svg
          ref={svg}
          className={"surface" + (moving ? " moving" : "")}
          role="img"
          aria-label={b.name}
          style={
            v && {
              backgroundPosition: `calc(50% - ${v.x * v.z}px) calc(50% - ${v.y * v.z}px)`,
              backgroundSize: `${grid}px ${grid}px`,
            }
          }
          onPointerDown={down}
          onPointerMove={motion}
          onPointerUp={up}
          onPointerCancel={up}
        >
          {v && (
            <g style={{ transform: "translate(50%,50%)" }}>
              <g transform={`scale(${v.z}) translate(${-v.x} ${-v.y})`}>
                <Marks items={items} font={font} />
              </g>
            </g>
          )}
        </svg>
        <div className="zoom panel">
          <button
            className="icon"
            aria-label={pick("缩小", "Zoom out")}
            onClick={() => zoom(0.8)}
          >
            <Minus size={17} />
          </button>
          <span>{Math.round((v?.z ?? 1) * 100)}%</span>
          <button
            className="icon"
            aria-label={pick("放大", "Zoom in")}
            onClick={() => zoom(1.25)}
          >
            <Plus size={17} />
          </button>
          <button
            className="icon"
            aria-label={pick("适应画面", "Fit")}
            onClick={fit}
          >
            <Maximize size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
