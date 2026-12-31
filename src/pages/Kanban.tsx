import {
  Archive,
  CircleCheck,
  Clock,
  FileText,
  Flag,
  Paperclip,
  Plus,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useApp, useRows } from "../app";
import { pick } from "../i18n";
import {
  active,
  areas,
  dayStart,
  dueText,
  move,
  pending,
  stageName,
  areaName,
  stages,
  task,
  type Area,
  type Stage,
  type Task,
} from "../model";
import { go } from "../nav";
import { enter, Marker, Tabs } from "../ui";

const order = Object.keys(stages) as Stage[];
export default function Kanban({ id }: { id?: string }) {
  const { engine, edit, toast } = useApp();
  const area: Area = id === "life" ? "life" : "work";
  const tasks = useRows<Task>("tasks");
  const [stage, setStage] = useState<Stage>("todo");
  const [drag, setDrag] = useState<string>();
  const [over, setOver] = useState<string>();
  const strip = useRef<HTMLDivElement>(null);
  const aimed = useRef<Stage>(undefined);
  const columns = useMemo(() => {
    const out = Object.fromEntries(
      order.map((s) => [s, [] as Task[]]),
    ) as Record<Stage, Task[]>;
    for (const t of tasks)
      if (active(t) && t.area === area) out[t.stage]?.push(t);
    for (const s of order)
      out[s].sort((a, b) =>
        s === "done"
          ? (b.done ?? 0) - (a.done ?? 0)
          : a.priority - b.priority || b.created - a.created,
      );
    return out;
  }, [tasks, area]);
  const pages = () => [
    ...strip.current!.querySelectorAll<HTMLElement>("[data-column]"),
  ];
  // On a phone the columns are pages, and the stage names are where you are.
  useEffect(() => {
    const el = strip.current!;
    let timer: ReturnType<typeof setTimeout>;
    function settle() {
      clearTimeout(timer);
      timer = setTimeout(() => (aimed.current = undefined), 120);
      if (el.scrollWidth <= el.clientWidth + 4) return;
      const i = Math.round(el.scrollLeft / (el.scrollWidth / order.length));
      const s = order[Math.min(i, order.length - 1)];
      if (!aimed.current) setStage(s);
    }
    el.addEventListener("scroll", settle, { passive: true });
    return () => el.removeEventListener("scroll", settle);
  }, []);
  function show(s: Stage) {
    setStage(s);
    aimed.current = s;
    const page = pages().find((p) => p.dataset.column === s)!;
    strip.current!.scrollTo({ left: page.offsetLeft, behavior: "smooth" });
  }
  function drop(e: React.DragEvent, fn: (t: Task) => void) {
    e.preventDefault();
    if (drag) engine.change<Task>("tasks", drag, fn);
    setDrag(undefined);
    setOver(undefined);
  }
  function archive() {
    const done = columns.done.map((t) => t.id);
    const set = (at?: number) =>
      done.forEach((x) =>
        engine.change<Task>("tasks", x, (t) => {
          if (at) t.archived = at;
          else delete t.archived;
        }),
      );
    set(Date.now());
    toast(pick(`已归档 ${done.length} 项`, `Archived ${done.length}`), () =>
      set(),
    );
  }
  return (
    <div className="page kanban">
      <header className="page-head">
        <h1 className="sr">{pick("看板", "Kanban")}</h1>
        <div className="sides" role="tablist" aria-label={pick("区域", "Area")}>
          <Marker />
          {(Object.keys(areas) as Area[]).map((a) => {
            const n = tasks.filter((t) => pending(t) && t.area === a).length;
            const away = a !== area;
            return (
              <button
                key={a}
                role="tab"
                aria-selected={!away}
                aria-label={areaName(a)}
                className={
                  away && drag ? "take" + (over === a ? " over" : "") : ""
                }
                onClick={() => go("kanban", a, true)}
                onDragOver={(e) => {
                  if (!drag || !away) return;
                  e.preventDefault();
                  setOver(a);
                }}
                onDragLeave={() => setOver(undefined)}
                onDrop={(e) => away && drop(e, (t) => void (t.area = a))}
              >
                {areaName(a)}
                {n > 0 && (
                  <small key={n} aria-hidden>
                    {n}
                  </small>
                )}
              </button>
            );
          })}
        </div>
      </header>
      <Tabs
        className="only-narrow stages"
        label={pick("阶段", "Stage")}
        value={stage}
        onChange={show}
        options={order.map((s) => ({
          id: s,
          name: (
            <>
              <i className="dot" data-stage={s} />
              {stageName(s)}
              {columns[s].length > 0 && <small>{columns[s].length}</small>}
            </>
          ),
        }))}
      />
      <div className="columns" ref={strip}>
        {order.map((s) => (
          <section
            key={s}
            data-column={s}
            aria-label={stageName(s)}
            className={"column" + (over === s ? " over" : "")}
            onDragOver={(e) => {
              if (!drag) return;
              e.preventDefault();
              setOver(s);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node))
                setOver(undefined);
            }}
            onDrop={(e) => drop(e, (t) => t.stage !== s && move(t, s))}
          >
            <h2>
              <i className="dot" data-stage={s} />
              {stageName(s)}
              {s === "done" && edit && columns.done.length > 0 && (
                <button
                  className="icon faint"
                  aria-label={pick("归档全部已完成", "Archive all done")}
                  title={pick("归档全部已完成", "Archive all done")}
                  onClick={archive}
                >
                  <Archive size={15} />
                </button>
              )}
              <span className="count">{columns[s].length}</span>
            </h2>
            <div className="cards">
              {columns[s].map((t) => (
                <Card
                  key={t.id}
                  t={t}
                  drag={setDrag}
                  dragging={drag === t.id}
                />
              ))}
              {edit && <Adder area={area} stage={s} />}
              {edit && s === "done" && columns.done.length > 0 && (
                <button
                  className="subtle only-narrow archive-all"
                  onClick={archive}
                >
                  <Archive size={15} />
                  {pick("归档全部", "Archive all")}
                </button>
              )}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
function Card({
  t,
  drag,
  dragging,
}: {
  t: Task;
  drag: (id?: string) => void;
  dragging: boolean;
}) {
  const { open, now, edit } = useApp();
  const late =
    !!t.due && !t.done && (t.dateOnly ? t.due < dayStart(now) : t.due < now);
  return (
    <button
      className={
        "card" +
        (t.stage === "done" ? " done" : "") +
        (dragging ? " lifted" : "")
      }
      draggable={edit && matchMedia("(pointer: fine)").matches}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", t.title);
        drag(t.id);
      }}
      onDragEnd={() => drag(undefined)}
      onClick={() => open({ kind: "task", id: t.id })}
    >
      <span>{t.title || pick("未命名任务", "Untitled task")}</span>
      <small>
        <em data-priority={t.priority}>
          <Flag size={13} />P{t.priority}
        </em>
        {t.body && (
          <FileText
            size={13}
            aria-label={pick("有描述", "Has a description")}
          />
        )}
        {t.files.length > 0 && (
          <Paperclip size={13} aria-label={pick("有附件", "Has files")} />
        )}
        {t.done ? (
          <em>
            <CircleCheck size={13} />
            {dueText({ ...t, due: t.done, dateOnly: false }, now)}
          </em>
        ) : (
          t.due && (
            <em data-late={late || undefined}>
              <Clock size={13} />
              {dueText(t, now)}
            </em>
          )
        )}
      </small>
    </button>
  );
}
function Adder({ area, stage }: { area: Area; stage: Stage }) {
  const { engine } = useApp();
  const [text, setText] = useState<string>();
  const label = pick(`新增${stages[stage][0]}`, `Add to ${stages[stage][1]}`);
  function add() {
    if (text?.trim()) engine.put("tasks", task(text, area, stage));
    setText("");
  }
  if (text === undefined)
    return (
      <button
        className="adder"
        aria-label={label}
        title={label}
        onClick={() => setText("")}
      >
        <Plus size={17} />
      </button>
    );
  return (
    <form
      className="card compose"
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <textarea
        autoFocus
        rows={2}
        aria-label={label}
        placeholder={pick("任务标题", "Task title")}
        enterKeyHint="done"
        value={text}
        onChange={(e) => setText(e.target.value.replace(/\n/g, " "))}
        onKeyDown={(e) => {
          if (enter(e)) {
            e.preventDefault();
            add();
          }
          if (e.key === "Escape") setText(undefined);
        }}
        onBlur={() => {
          if (text.trim()) add();
          setText(undefined);
        }}
      />
    </form>
  );
}
