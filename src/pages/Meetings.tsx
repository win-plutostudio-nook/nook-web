import {
  ArrowLeft,
  AudioLines,
  CalendarDays,
  Check,
  Copy,
  Highlighter,
  Search,
  SquareCheckBig,
  X,
} from "lucide-react";
import {
  Fragment,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useApp, useRows } from "../app";
import { pick } from "../i18n";
import Markdown from "../Markdown";
import type { Line, Meeting } from "../meetingTypes";
import { localDay, time, type ScheduleEntry, type Task } from "../model";
import { go } from "../nav";
import { currentSlot } from "../planner";
import { live } from "../rows";
import { Quiet, Tabs } from "../ui";
import { dayLabel, weekday } from "../when";

const pad = (n: number) => String(n).padStart(2, "0");
function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const rest = pad(Math.floor((s % 3600) / 60)) + ":" + pad(s % 60);
  return h ? h + ":" + rest : rest;
}
function lasted(ms: number) {
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return pick("不到 1 分钟", "Under 1 min");
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h && pick(h + " 小时", h + " hr"), m && pick(m + " 分钟", m + " min")]
    .filter(Boolean)
    .join(" ");
}
export const nameless = () => pick("未命名会议", "Untitled meeting");
// The same form the desktop app writes: [hh:mm:ss], hours optional.
const cited = /\[(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\](?![(:])/g;

type Tab = "minutes" | "words" | "notes";
/** The first place the words appear, and a few of them to show. */
function match(m: Meeting, needle: string): { tab?: Tab; text: string } | null {
  if (!needle) return { text: "" };
  const has = (s?: string) => !!s && s.toLowerCase().includes(needle);
  const around = (s: string) => {
    const flat = s.replace(/\[[\d:]+\]|[#*>`_]/g, "").replace(/\s+/g, " ");
    const at = flat.toLowerCase().indexOf(needle);
    return at > 14 ? "…" + flat.slice(at - 10) : flat;
  };
  if (has(m.title)) return { text: "" };
  if (has(m.summary)) return { tab: "minutes", text: around(m.summary) };
  for (const l of m.lines) {
    if (has(l.text)) return { tab: "words", text: around(l.text) };
    if (has(l.translation))
      return { tab: "words", text: around(l.translation!) };
  }
  for (const n of m.notes)
    if (has(n.text)) return { tab: "notes", text: around(n.text) };
  const action = m.actions.find((a) => has(a.title));
  return action ? { tab: "minutes", text: action.title } : null;
}
function Hit({ text, needle }: { text: string; needle: string }) {
  const at = needle ? text.toLowerCase().indexOf(needle) : -1;
  if (at < 0) return <>{text}</>;
  const end = at + needle.length;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, end)}</mark>
      {text.slice(end)}
    </>
  );
}

/** What was recorded on the desktop, to read and search anywhere. */
export default function Meetings({ id }: { id?: string }) {
  const { now, engine } = useApp();
  const rows = useRows<Meeting>("meetings");
  const [query, setQuery] = useState("");
  const needle = useDeferredValue(query.trim().toLowerCase());
  const all = useMemo(
    () => live(rows).sort((a, b) => b.created - a.created),
    [rows],
  );
  const shown = useMemo(
    () =>
      all.flatMap((m) => {
        const hit = match(m, needle);
        return hit ? [{ m, hit }] : [];
      }),
    [all, needle],
  );
  const open = all.find((m) => m.id === id);
  useEffect(() => {
    if (id && !open && engine.status.at) go("meetings", undefined, true);
  }, [id, !open, engine.status.at]);
  let day = "";
  return (
    <div className={"page notes meetings" + (open ? " reading" : "")}>
      <div className="note-side">
        <header className="page-head">
          <h1>{pick("会议", "Meetings")}</h1>
        </header>
        <label className="find">
          <Search size={16} aria-hidden />
          <input
            type="search"
            aria-label={pick("搜索会议", "Search meetings")}
            placeholder={pick("搜索会议", "Search meetings")}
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
        <ul className="note-list scroll">
          {shown.map(({ m, hit }) => {
            const on = localDay(m.created);
            const head = on !== day && (day = on);
            return (
              <Fragment key={m.id}>
                {head && (
                  <li className="day-head">
                    <h2>
                      {dayLabel(on, now)} <small>{weekday(on)}</small>
                    </h2>
                  </li>
                )}
                <li>
                  <button
                    aria-current={m.id === id || undefined}
                    onClick={() => go("meetings", m.id)}
                  >
                    <b>
                      <Hit text={m.title || nameless()} needle={needle} />
                    </b>
                    <time>{time(m.created)}</time>
                    <span>
                      {hit.text ? (
                        <Hit text={hit.text} needle={needle} />
                      ) : (
                        lasted(m.duration)
                      )}
                    </span>
                  </button>
                </li>
              </Fragment>
            );
          })}
          {!shown.length && (
            <Quiet icon={<AudioLines size={24} />}>
              {needle
                ? pick("没有匹配项", "No matches")
                : pick("在桌面端录音", "Record on the desktop app")}
            </Quiet>
          )}
        </ul>
      </div>
      <div className="note-main panel">
        {open ? (
          <Reader
            key={open.id + needle}
            m={open}
            needle={needle}
            start={match(open, needle)?.tab}
          />
        ) : (
          <Quiet icon={<AudioLines size={26} />}>
            {pick("选择一场会议", "Choose a meeting")}
          </Quiet>
        )}
      </div>
    </div>
  );
}

function Reader({
  m,
  needle,
  start,
}: {
  m: Meeting;
  needle: string;
  start?: Tab;
}) {
  const { now, open } = useApp();
  const events = useRows<ScheduleEntry>("schedule");
  const event = events.find((e) => e.id === m.eventId && !e.deleted);
  const [tab, show] = useState<Tab>(
    start ??
      (m.summary || m.actions.length || !m.lines.length ? "minutes" : "words"),
  );
  const [at, aim] = useState<number>();
  const text = () =>
    tab === "minutes"
      ? m.summary
      : m.lines
          .map((l) =>
            [
              `${clock(l.at)}  ${m.speakers[l.speaker] ?? l.speaker}`,
              l.text,
              l.translation,
            ]
              .filter(Boolean)
              .join("\n"),
          )
          .join("\n\n");
  function jump(ms: number) {
    aim(ms);
    show("words");
  }
  return (
    <>
      <header className="note-head">
        <button
          className="icon only-narrow"
          aria-label={pick("返回", "Back")}
          onClick={() => go("meetings", undefined, true)}
        >
          <ArrowLeft size={20} />
        </button>
        <h2>{m.title || nameless()}</h2>
        {(tab === "minutes" ? !!m.summary : tab === "words") && (
          <CopyText text={text} />
        )}
      </header>
      <div className="meeting-facts">
        <time>
          {dayLabel(localDay(m.created), now)} {time(m.created)}
        </time>
        <span>{lasted(m.duration)}</span>
        {event && (
          <button onClick={() => open({ kind: "event", id: event.id })}>
            <CalendarDays size={14} aria-hidden />
            <span>{currentSlot(event).title}</span>
          </button>
        )}
      </div>
      <Tabs
        label={pick("会议内容", "Meeting")}
        value={tab}
        onChange={(next) => {
          aim(undefined);
          show(next);
        }}
        options={[
          { id: "minutes", name: pick("纪要", "Minutes") },
          { id: "words", name: pick("逐字稿", "Transcript") },
          { id: "notes", name: pick("笔记", "Notes") },
        ]}
      />
      <div className="scroll note-body" key={tab}>
        {tab === "minutes" ? (
          <>
            {m.summary && (
              <Markdown
                body={m.summary.replace(cited, (_, h, min, s) => {
                  const ms = (+(h ?? 0) * 3600 + +min * 60 + +s) * 1000;
                  return `[${clock(ms)}](#t=${ms})`;
                })}
                onTime={jump}
              />
            )}
            <Actions m={m} jump={jump} />
            {!m.summary && !m.actions.length && (
              <Quiet>{pick("还没有纪要", "No minutes yet")}</Quiet>
            )}
          </>
        ) : tab === "words" ? (
          <Words m={m} needle={needle} at={at} />
        ) : m.notes.length ? (
          <ul className="jots">
            {[...m.notes]
              .sort((a, b) => a.at - b.at)
              .map((n) => (
                <li key={n.id}>
                  <button className="moment" onClick={() => jump(n.at)}>
                    {clock(n.at)}
                  </button>
                  <p>
                    <Hit text={n.text} needle={needle} />
                  </p>
                </li>
              ))}
          </ul>
        ) : (
          <Quiet>{pick("没有笔记", "No notes")}</Quiet>
        )}
      </div>
    </>
  );
}

function CopyText({ text }: { text: () => string }) {
  const [copied, mark] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => mark(false), 1400);
    return () => clearTimeout(timer);
  }, [copied]);
  const label = copied ? pick("已复制", "Copied") : pick("复制", "Copy");
  return (
    <button
      className="icon"
      aria-label={label}
      title={label}
      onClick={() =>
        void navigator.clipboard?.writeText(text()).then(
          () => mark(true),
          () => {},
        )
      }
    >
      {copied ? <Check size={18} /> : <Copy size={18} />}
    </button>
  );
}

function Actions({ m, jump }: { m: Meeting; jump: (ms: number) => void }) {
  const { now, open } = useApp();
  const tasks = useRows<Task>("tasks");
  if (!m.actions.length) return null;
  return (
    <section className="meeting-actions">
      <h3>{pick("行动项", "Action items")}</h3>
      <ul>
        {m.actions.map((a) => {
          const task = tasks.find((t) => t.id === a.taskId && !t.deleted);
          return (
            <li key={a.id}>
              {task ? (
                <button
                  className="deed"
                  data-done={task.stage === "done" || undefined}
                  onClick={() => open({ kind: "task", id: task.id })}
                >
                  <SquareCheckBig size={16} aria-hidden />
                  <span>{task.title}</span>
                </button>
              ) : (
                <span className="deed">
                  <i aria-hidden />
                  <span>{a.title}</span>
                </span>
              )}
              <small>
                {[a.owner, a.due && dayLabel(a.due, now)]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
              {a.at !== undefined && (
                <button className="moment" onClick={() => jump(a.at!)}>
                  {clock(a.at)}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Words({ m, needle, at }: { m: Meeting; needle: string; at?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [starred, only] = useState(false);
  const stars = m.lines.filter((l) => l.star).length;
  const turns = useMemo(() => {
    const out: { speaker: string; lines: Line[] }[] = [];
    for (const l of starred ? m.lines.filter((l) => l.star) : m.lines)
      if (
        out.at(-1)?.speaker === l.speaker &&
        l.at - out.at(-1)!.lines[0].at < 120000
      )
        out.at(-1)!.lines.push(l);
      else out.push({ speaker: l.speaker, lines: [l] });
    return out;
  }, [m.lines, starred]);
  const people = useMemo(
    () => [
      ...new Set([
        ...Object.keys(m.speakers),
        ...m.lines.map((l) => l.speaker),
      ]),
    ],
    [m.speakers, m.lines],
  );
  const target =
    at === undefined
      ? undefined
      : (m.lines.filter((l) => l.at <= at + 250).at(-1) ?? m.lines[0])?.id;
  useEffect(() => {
    box.current
      ?.querySelector(target ? "[data-here]" : "mark")
      ?.scrollIntoView({ block: "center" });
  }, [target, needle]);
  if (!m.lines.length)
    return <Quiet>{pick("没有听到内容", "Nothing was heard")}</Quiet>;
  return (
    <div className="words-list" ref={box}>
      {stars > 0 && (
        <button
          className="star-only"
          aria-pressed={starred}
          aria-label={pick("只看重点", "Marked only")}
          onClick={() => only(!starred)}
        >
          <Highlighter size={14} aria-hidden />
          {stars}
        </button>
      )}
      {turns.map((turn) => (
        <section
          key={turn.lines[0].id}
          data-tint={people.indexOf(turn.speaker) % 6}
        >
          <h3>{m.speakers[turn.speaker] ?? turn.speaker}</h3>
          {turn.lines.map((l) => (
            <div
              className="said"
              key={l.id}
              data-star={l.star || undefined}
              data-here={l.id === target || undefined}
            >
              <time>{clock(l.at)}</time>
              <p>
                <span>
                  <Hit text={l.text} needle={needle} />
                </span>
                {l.translation && l.translation !== l.text && (
                  <small>
                    <Hit text={l.translation} needle={needle} />
                  </small>
                )}
              </p>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
