import {
  ArrowRight,
  Bell,
  ChevronDown,
  Ellipsis,
  HandCoins,
  History,
  ListPlus,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Undo2,
} from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Markdown from "../Markdown";
import { api } from "../api";
import { useApp, useRows } from "../app";
import { say } from "../errors";
import { money, outstanding } from "../finance";
import { pick } from "../i18n";
import {
  areaName,
  areas,
  dueText,
  localDay,
  move,
  time,
  type Area,
  type DailyItem,
  type Loan,
  type ScheduleEntry,
  type Task,
} from "../model";
import { occurrences, type Occurrence } from "../planner";
import { addDaily, groups, live, moveDaily, setDeleted, toTask } from "../rows";
import { enter, Quiet, Sheet, Tabs, Tick, useLeave } from "../ui";
import { addDays, dayLabel, weekday } from "../when";
import { useComplete } from "./complete";

export default function Today() {
  const { today, now, session } = useApp();
  const [at, show] = useState<"today" | "next">("today");
  const [past, setPast] = useState(false);
  const next = addDays(today, 1);
  const date = new Date(now);
  return (
    <div className="page">
      <header className="page-head">
        <h1>
          {pick(
            `${date.getMonth() + 1}月${date.getDate()}日`,
            date.toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
            }),
          )}{" "}
          <span>{weekday(today)}</span>
        </h1>
        <button
          className="icon"
          aria-label={pick("往日清单", "Past lists")}
          title={pick("往日清单", "Past lists")}
          onClick={() => setPast(true)}
        >
          <History size={19} />
        </button>
      </header>
      <div className="scroll today">
        <section className="panel daily" data-day={at}>
          <Tabs
            className="only-narrow"
            label={pick("清单日期", "List day")}
            value={at}
            onChange={show}
            options={[
              { id: "today", name: pick("今天", "Today") },
              { id: "next", name: pick("明天", "Tomorrow") },
            ]}
          />
          <DayList day={today} name={pick("今天", "Today")} other={next} />
          <DayList day={next} name={pick("明天", "Tomorrow")} other={today} />
        </section>
        <section className="panel agenda">
          {session.todayEnabled && <Brief />}
          <Agenda />
        </section>
        <section className="panel timeline">
          <Timeline />
        </section>
      </div>
      {past && <Past close={() => setPast(false)} />}
    </div>
  );
}

function DayList({
  day,
  name,
  other,
}: {
  day: string;
  name: string;
  other: string;
}) {
  const { edit, today } = useApp();
  const rows = useRows<DailyItem>("daily");
  const [menu, setMenu] = useState<string>();
  const list = useMemo(() => {
    const shown = live(rows).filter(
      (r) => r.day === day && !r.forwarded && !r.converted,
    );
    return [...shown.filter((r) => !r.done), ...shown.filter((r) => r.done)];
  }, [rows, day]);
  const done = list.filter((r) => r.done).length;
  const chosen = list.find((r) => r.id === menu);
  return (
    <div className={"day-list" + (day === today ? "" : " next")}>
      <h2 className="only-wide">
        {name}
        <time>{weekday(day)}</time>
        {done > 0 && (
          <span className="count">
            {done}/{list.length}
          </span>
        )}
      </h2>
      <ul>
        {list.map((r) => (
          <DayRow key={r.id} r={r} menu={() => setMenu(r.id)} />
        ))}
      </ul>
      {edit && <AddLine day={day} />}
      {!edit && !list.length && (
        <small>{pick("没有内容", "Nothing here")}</small>
      )}
      {chosen && (
        <RowMenu r={chosen} other={other} close={() => setMenu(undefined)} />
      )}
    </div>
  );
}
function DayRow({ r, menu }: { r: DailyItem; menu: () => void }) {
  const { engine, edit } = useApp();
  const [text, setText] = useState<string>();
  function save() {
    const title = text?.trim();
    if (title)
      engine.change<DailyItem>("daily", r.id, (x) => void (x.title = title));
    setText(undefined);
  }
  return (
    <li className={"entry" + (r.done ? " done" : "")}>
      <Tick
        square
        done={!!r.done}
        label={r.title}
        disabled={!edit}
        onClick={() =>
          engine.change<DailyItem>("daily", r.id, (x) => {
            if (x.done) delete x.done;
            else x.done = Date.now();
          })
        }
      />
      {text !== undefined ? (
        <input
          autoFocus
          aria-label={pick("内容", "Text")}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (enter(e)) save();
            if (e.key === "Escape") setText(undefined);
          }}
        />
      ) : (
        <button
          className="words"
          disabled={!edit || !!r.done}
          onClick={() => setText(r.title)}
        >
          <span>{r.title}</span>
        </button>
      )}
      {edit && (
        <button
          className="icon faint"
          aria-label={pick("更多操作：", "More for ") + r.title}
          onClick={menu}
        >
          <Ellipsis size={17} />
        </button>
      )}
    </li>
  );
}
function AddLine({ day }: { day: string }) {
  const { engine } = useApp();
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  function add(value = text) {
    if (!value.trim()) return;
    addDaily(engine, day, value);
    setText("");
  }
  return (
    <form
      className="entry add"
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <button
        type="button"
        className="tick"
        aria-label={pick("添加", "Add")}
        onClick={() => (text.trim() ? add() : input.current?.focus())}
      >
        <Plus size={16} />
      </button>
      <input
        ref={input}
        aria-label={pick("添加一项", "Add an item")}
        placeholder={pick("添加一项", "Add an item")}
        enterKeyHint="done"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          const pasted = e.clipboardData.getData("text");
          if (!/\n/.test(pasted.trim())) return;
          e.preventDefault();
          add(text + pasted);
        }}
      />
    </form>
  );
}
function RowMenu({
  r,
  other,
  close,
}: {
  r: DailyItem;
  other: string;
  close: () => void;
}) {
  const { engine, today, toast } = useApp();
  const leave = useLeave();
  const act = (fn: () => void) => () => {
    fn();
    leave();
  };
  return (
    <Sheet title={r.title} onClose={close}>
      <div className="menu">
        {!r.done && (
          <button
            onClick={act(() => {
              moveDaily(engine, r.id, other);
              toast(
                other > r.day
                  ? pick("已移到明天", "Moved to tomorrow")
                  : pick("已移到今天", "Moved to today"),
                () => moveDaily(engine, r.id, r.day),
              );
            })}
          >
            {r.day === today ? <ArrowRight size={18} /> : <Undo2 size={18} />}
            {r.day === today
              ? pick("移到明天", "Move to tomorrow")
              : pick("移到今天", "Move to today")}
          </button>
        )}
        {!r.done &&
          (Object.keys(areas) as Area[]).map((a) => (
            <button
              key={a}
              onClick={act(() => {
                toTask(engine, r.id, a);
                toast(pick("已加入看板", "Added to Kanban"));
              })}
            >
              <ListPlus size={18} />
              {pick(
                `加入看板：${areas[a][0]}`,
                `Add to Kanban, ${areas[a][1]}`,
              )}
            </button>
          ))}
        <button
          className="danger"
          onClick={act(() => {
            setDeleted(engine, "daily", r.id);
            toast(pick("已移至回收站", "Moved to trash"), () =>
              setDeleted(engine, "daily", r.id, false),
            );
          })}
        >
          <Trash2 size={18} />
          {pick("移至回收站", "Move to trash")}
        </button>
      </div>
    </Sheet>
  );
}
function Past({ close }: { close: () => void }) {
  const { today, now } = useApp();
  const rows = useRows<DailyItem>("daily");
  const [more, setMore] = useState(14);
  const days = useMemo(() => {
    const map = new Map<string, DailyItem[]>();
    for (const r of live(rows))
      if (r.day < today) map.set(r.day, [...(map.get(r.day) ?? []), r]);
    return [...map].sort(([a], [b]) => b.localeCompare(a));
  }, [rows, today]);
  return (
    <Sheet title={pick("往日清单", "Past lists")} onClose={close}>
      {!days.length && (
        <Quiet>{pick("还没有往日清单", "No past lists yet")}</Quiet>
      )}
      {days.slice(0, more).map(([day, list]) => (
        <section key={day} className="past">
          <h3>
            {dayLabel(day, now)} <small>{weekday(day)}</small>
          </h3>
          <ul>
            {list.map((r) => (
              <li key={r.id} data-done={!!r.done || undefined}>
                {r.title}
                {r.forwarded && (
                  <ArrowRight
                    size={14}
                    aria-label={pick("已顺延", "Carried over")}
                  />
                )}
                {r.converted && (
                  <ListPlus
                    size={14}
                    aria-label={pick("已加入看板", "Added to Kanban")}
                  />
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {days.length > more && (
        <button className="subtle" onClick={() => setMore(more + 30)}>
          {pick("更早", "Earlier")}
        </button>
      )}
    </Sheet>
  );
}

type Said = { text: string; at: number };
function Brief() {
  const { engine, edit, toast, now } = useApp();
  const [said, setSaid] = useState<Said | undefined>(() =>
    engine.setting("today"),
  );
  const [busy, setBusy] = useState(false);
  const minute = Math.floor(now / 300000);
  function keep(next: Said) {
    setSaid(next);
    if (next.at !== engine.setting<Said>("today")?.at)
      engine.set("today", next);
  }
  useEffect(() => {
    api<Said>("/today").then(keep, () => {});
  }, [engine, minute]);
  async function refresh() {
    setBusy(true);
    try {
      keep(await api<Said>("/today", {}, { timeout: 90000 }));
    } catch (e) {
      toast(say(e));
    }
    setBusy(false);
  }
  const body = said?.text ?? "";
  const hasText = !!body.trim();
  if (!hasText && !edit) return null;
  const old = !!said?.at && localDay(said.at) !== localDay(now);
  return (
    <div className="brief" aria-busy={busy}>
      <Sparkles size={17} aria-hidden />
      <div>
        {hasText ? (
          <BriefText body={body} />
        ) : (
          <p>
            {busy
              ? pick("正在整理今天", "Reading your day")
              : pick("今天还没有简报", "No brief yet today")}
          </p>
        )}
        {old && (
          <small>
            {dayLabel(localDay(said!.at), now) + " " + time(said!.at)}
          </small>
        )}
      </div>
      {edit && (
        <button
          className="icon"
          disabled={busy}
          aria-label={pick("重新生成", "Refresh brief")}
          title={pick("重新生成", "Refresh brief")}
          onClick={refresh}
        >
          <RefreshCw size={16} />
        </button>
      )}
    </div>
  );
}

function BriefText({ body }: { body: string }) {
  const id = useId();
  const content = useRef<HTMLDivElement>(null);
  const [size, measure] = useState({ full: 0, limit: 0 });
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    const box = content.current!;
    function read() {
      const em = parseFloat(getComputedStyle(box).fontSize);
      const limit = Math.round(em * (box.clientWidth < 250 ? 8 : 10));
      const full = box.offsetHeight;
      measure({ full, limit: full > limit + 2 * em ? limit : full });
    }
    read();
    const observer = new ResizeObserver(read);
    observer.observe(box);
    return () => observer.disconnect();
  }, [body]);

  const long = size.full > size.limit;
  const clipped = long && !open;
  function toggle() {
    const box = content.current!;
    if (
      open &&
      box.getBoundingClientRect().top <
        box.closest(".scroll")!.getBoundingClientRect().top
    )
      box.parentElement!.scrollIntoView({ block: "start" });
    setOpen(!open);
  }
  return (
    <>
      <div
        id={id}
        className="brief-window"
        data-clipped={clipped || undefined}
        style={{
          height: long ? (clipped ? size.limit : size.full) : undefined,
        }}
        onFocusCapture={(event) => {
          if (
            clipped &&
            event.target.getBoundingClientRect().bottom >
              event.currentTarget.getBoundingClientRect().bottom - 20
          )
            setOpen(true);
        }}
      >
        <div ref={content} className="brief-content">
          <Markdown body={body} />
        </div>
      </div>
      {long && (
        <button
          type="button"
          className="more"
          aria-controls={id}
          aria-expanded={open}
          onClick={toggle}
        >
          {open ? pick("收起", "Less") : pick("展开", "More")}
          <ChevronDown size={14} />
        </button>
      )}
    </>
  );
}

function Agenda() {
  const { now } = useApp();
  const tasks = useRows<Task>("tasks");
  const [area, setArea] = useState<Area | "all">("all");
  const g = useMemo(
    () =>
      groups(
        tasks.filter((t) => area === "all" || t.area === area),
        now,
      ),
    [tasks, now, area],
  );
  const names = {
    late: pick("已逾期", "Overdue"),
    doing: pick("进行中", "Doing"),
    today: pick("今日到期", "Due today"),
  };
  const empty = !g.late.length && !g.doing.length && !g.today.length;
  return (
    <>
      <Tabs
        className="small"
        label={pick("筛选区域", "Filter by area")}
        value={area}
        onChange={setArea}
        options={[
          { id: "all", name: pick("全部", "All") },
          { id: "work", name: areaName("work") },
          { id: "life", name: areaName("life") },
        ]}
      />
      {empty && (
        <Quiet>{pick("今日暂无待处理任务", "Nothing due today")}</Quiet>
      )}
      {(["late", "doing", "today"] as const).map(
        (k) =>
          g[k].length > 0 && (
            <div key={k} className="group" data-tone={k}>
              <h3>
                {names[k]} <span className="count">{g[k].length}</span>
              </h3>
              {g[k].map((t) => (
                <TaskLine key={t.id} t={t} late={k === "late"} />
              ))}
            </div>
          ),
      )}
    </>
  );
}
function TaskLine({ t, late }: { t: Task; late: boolean }) {
  const { engine, edit, open, now, toast } = useApp();
  const [going, setGoing] = useState(false);
  function finish() {
    if (going) return;
    setGoing(true);
    const before = t.stage;
    // The strike is drawn first, then the row leaves.
    setTimeout(() => {
      engine.change<Task>("tasks", t.id, (x) => move(x, "done"));
      toast(pick("已完成", "Completed"), () =>
        engine.change<Task>("tasks", t.id, (x) => move(x, before)),
      );
    }, 320);
  }
  return (
    <div className={"task-line" + (going ? " going" : "")}>
      <Tick
        done={going}
        half={t.stage === "doing"}
        disabled={!edit}
        label={pick("完成 ", "Complete ") + t.title}
        onClick={finish}
      />
      <button
        className="words"
        onClick={() => open({ kind: "task", id: t.id })}
      >
        <span>{t.title || pick("未命名任务", "Untitled task")}</span>
      </button>
      {t.due && <time data-late={late || undefined}>{dueText(t, now)}</time>}
    </div>
  );
}

function Timeline() {
  const { today, now, open, edit } = useApp();
  const entries = useRows<ScheduleEntry>("schedule");
  const loans = useRows<Loan>("loans");
  const [complete, dialog] = useComplete();
  const end = addDays(today, 7);
  const all = useMemo(
    () => occurrences(entries, today, end),
    [entries, today, end],
  );
  // A reminder that slipped stays on today's line until it is dealt with.
  const missed = useMemo(
    () =>
      occurrences(entries, addDays(today, -60), addDays(today, -1)).filter(
        (o) => o.entry.kind === "reminder" && !o.projected,
      ),
    [entries, today],
  );
  const current = [...missed, ...all.filter((o) => o.day <= today)];
  type Ahead = {
    day: string;
    time?: string;
    name: string;
    note?: string;
    go: () => void;
    pay?: boolean;
    bell?: boolean;
  };
  const ahead = (
    [
      ...all
        .filter((o) => o.day > today)
        .map((o) => ({
          day: o.day,
          time: o.time,
          name: o.title,
          note: o.time,
          bell: o.entry.kind === "reminder",
          go: () => open({ kind: "event", id: o.entry.id }),
        })),
      ...live(loans).flatMap((l) =>
        l.installments
          .filter((i) => outstanding(i) && i.day >= today && i.day <= end)
          .map((i) => ({
            day: i.day,
            name: [l.platform, l.title].filter(Boolean).join(" "),
            note: (i.estimated ? "≈ " : "") + money(outstanding(i), l.currency),
            pay: true,
            go: () => open({ kind: "loan", id: l.id }),
          })),
      ),
    ] as Ahead[]
  ).sort(
    (a, b) =>
      a.day.localeCompare(b.day) || (a.time ?? "").localeCompare(b.time ?? ""),
  );
  const clock = time(now);
  const before = (o: Occurrence) => o.day < today || !o.time || o.time <= clock;
  const split = current.filter(before).length;
  const row = (o: Occurrence) => {
    const running =
      o.entry.kind === "event" &&
      !!o.time &&
      o.time <= clock &&
      !!o.endTime &&
      (o.endTime > clock || (o.endDay ?? o.day) > today);
    return (
      <li
        key={o.entry.id + o.slot}
        className={"tl" + (running ? " running" : "")}
      >
        <time data-late={o.day < today || undefined}>
          {o.day < today
            ? dayLabel(o.day, now)
            : (o.time ?? pick("全天", "All day"))}
        </time>
        {o.entry.kind === "reminder" ? (
          <Tick
            done={false}
            disabled={!edit}
            label={pick("完成 ", "Complete ") + o.title}
            onClick={() => complete(o.entry)}
          />
        ) : (
          <i className="bar" />
        )}
        <button
          className="words"
          onClick={() => open({ kind: "event", id: o.entry.id })}
        >
          <span>{o.title}</span>
        </button>
        {o.endTime && <time>{o.endTime}</time>}
      </li>
    );
  };
  return (
    <>
      <ol className="tl-list">
        {current.slice(0, split).map(row)}
        <li className="now" aria-label={pick("现在 ", "Now ") + clock}>
          <time>{clock}</time>
        </li>
        {current.slice(split).map(row)}
      </ol>
      {ahead.length > 0 && (
        <ul className="ahead">
          {ahead.map((a, i) => (
            <li key={i}>
              <time>
                {a.day !== ahead[i - 1]?.day &&
                  (a.day <= addDays(today, 1)
                    ? dayLabel(a.day, now)
                    : weekday(a.day) + " " + +a.day.slice(8))}
              </time>
              {a.pay ? (
                <HandCoins size={15} aria-hidden />
              ) : a.bell ? (
                <Bell size={15} aria-hidden />
              ) : (
                <i />
              )}
              <button className="words" onClick={a.go}>
                <span>{a.name}</span>
              </button>
              <small>{a.note}</small>
            </li>
          ))}
        </ul>
      )}
      {dialog}
    </>
  );
}
