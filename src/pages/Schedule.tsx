import {
  Bell,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  HandCoins,
  Plus,
  Repeat as Loop,
  SquareCheck,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useApp, useRows, useVersion } from "../app";
import { money, outstanding } from "../finance";
import { current, pick } from "../i18n";
import {
  localDay,
  move,
  pending,
  time,
  uid,
  type Appointment,
  type Loan,
  type Repeat,
  type ScheduleEntry,
  type Task,
} from "../model";
import { go } from "../nav";
import { conflicts, currentSlot, editEntry, occurrences } from "../planner";
import { live, setDeleted } from "../rows";
import {
  Choice,
  Grow,
  Quiet,
  Sheet,
  Switch,
  Tabs,
  Tick,
  useLeave,
} from "../ui";
import {
  addDays,
  dayLabel,
  monthLabel,
  monthShift,
  monthStart,
  repeatLabel,
  unitLabel,
  weekday,
  weekStart,
} from "../when";
import { useComplete } from "./complete";
import { Linked, LinkedMeetings } from "./Linked";

type Mark = {
  key: string;
  day: string;
  time?: string;
  end?: string;
  name: string;
  kind: "event" | "reminder" | "task" | "loan";
  note?: string;
  late?: boolean;
  repeats?: boolean;
  open: () => void;
  tick?: () => void;
};
export default function Calendar({ id }: { id?: string }) {
  const { today, now, open, edit, engine, toast } = useApp();
  const day = id && /^\d{4}-\d\d-\d\d$/.test(id) ? id : today;
  const month = monthStart(day);
  const [turn, setTurn] = useState(0);
  const entries = useRows<ScheduleEntry>("schedule");
  const tasks = useRows<Task>("tasks");
  const loans = useRows<Loan>("loans");
  const [finish, dialog] = useComplete();
  const first = weekStart(month);
  const days = useMemo(
    () => Array.from({ length: 42 }, (_, i) => addDays(first, i)),
    [first],
  );
  const weeks =
    days[35] < monthShift(month, 1)
      ? 6
      : days[28] < monthShift(month, 1)
        ? 5
        : 4;
  const grid = days.slice(0, weeks * 7);
  const last = grid.at(-1)!;
  const marks = useMemo(() => {
    const out = new Map<string, Mark[]>();
    const add = (m: Mark) => out.set(m.day, [...(out.get(m.day) ?? []), m]);
    for (const o of occurrences(entries, first, last)) {
      const end = o.endDay && o.endDay > o.day ? o.endDay : o.day;
      // An event over several days shows on each of them.
      for (
        let d = o.day < first ? first : o.day;
        d <= end && d <= last;
        d = addDays(d, 1)
      )
        add({
          key: o.entry.id + o.slot + d,
          day: d,
          time: d === o.day ? o.time : undefined,
          end: d === end ? o.endTime : undefined,
          name: o.title,
          kind: o.entry.kind,
          late: o.entry.kind === "reminder" && o.day < today,
          repeats: !!o.entry.repeat,
          open: () => open({ kind: "event", id: o.entry.id }),
          tick:
            o.entry.kind === "reminder" && !o.projected
              ? () => finish(o.entry)
              : undefined,
        });
    }
    for (const t of tasks)
      if (t.due && pending(t))
        add({
          key: t.id,
          day: localDay(t.due),
          time: t.dateOnly ? undefined : time(t.due),
          name: t.title,
          kind: "task",
          late: t.due < now,
          open: () => open({ kind: "task", id: t.id }),
          tick: () => {
            const before = t.stage;
            engine.change<Task>("tasks", t.id, (x) => move(x, "done"));
            toast(pick("已完成", "Completed"), () =>
              engine.change<Task>("tasks", t.id, (x) => move(x, before)),
            );
          },
        });
    for (const l of live(loans))
      for (const i of l.installments)
        if (outstanding(i))
          add({
            key: i.id,
            day: i.day,
            name: [l.platform, l.title].filter(Boolean).join(" "),
            kind: "loan",
            note: (i.estimated ? "≈ " : "") + money(outstanding(i), l.currency),
            late: i.day < today,
            open: () => open({ kind: "loan", id: l.id }),
          });
    for (const list of out.values())
      list.sort((a, b) => (a.time ?? "").localeCompare(b.time ?? ""));
    return out;
  }, [entries, tasks, loans, first, last, today, Math.floor(now / 60000)]);
  function show(next: string) {
    const m = monthStart(next);
    setTurn(m === month ? 0 : m > month ? 1 : -1);
    go("calendar", next === today ? undefined : next, true);
  }
  const step = (n: number) => {
    const m = monthShift(month, n);
    show(m === monthStart(today) ? today : m);
  };
  const list = marks.get(day) ?? [];
  const names = [0, 1, 2, 3, 4, 5, 6].map((i) => weekday(addDays(first, i)));
  const [year, no] = month.split("-");
  return (
    <div className="page calendar">
      <header className="page-head">
        <h1>
          {pick(
            <>{+no}月</>,
            <>
              <b className="only-wide">{monthLabel(month)}</b>
              <b className="only-narrow">{monthLabel(month).slice(0, 3)}</b>
            </>,
          )}{" "}
          <span>{year}</span>
        </h1>
        <div className="row">
          <button
            className="icon"
            aria-label={pick("上月", "Previous month")}
            onClick={() => step(-1)}
          >
            <ChevronLeft size={20} />
          </button>
          <button
            className="subtle"
            disabled={day === today}
            onClick={() => show(today)}
          >
            {pick("今天", "Today")}
          </button>
          <button
            className="icon"
            aria-label={pick("下月", "Next month")}
            onClick={() => step(1)}
          >
            <ChevronRight size={20} />
          </button>
          {edit && (
            <button
              className="primary round"
              aria-label={pick("新建日程", "New event")}
              onClick={() => open({ kind: "event", day })}
            >
              <Plus size={19} />
            </button>
          )}
        </div>
      </header>
      <div className="cal-body">
        <section className="panel month" aria-label={pick("月历", "Month")}>
          <div className="week-names" aria-hidden>
            {names.map((n) => (
              <span key={n}>{current() === "zh" ? n.slice(1) : n}</span>
            ))}
          </div>
          <div
            className="month-grid"
            key={month}
            data-turn={turn}
            style={{ gridTemplateRows: `repeat(${weeks}, minmax(0, 1fr))` }}
          >
            {grid.map((d) => {
              const rows = marks.get(d) ?? [];
              return (
                <button
                  key={d}
                  className={
                    "cell" +
                    (d.slice(0, 7) === month.slice(0, 7) ? "" : " other")
                  }
                  aria-pressed={d === day}
                  aria-current={d === today ? "date" : undefined}
                  aria-label={
                    dayLabel(d, now) + (rows.length ? " " + rows.length : "")
                  }
                  onClick={() => show(d)}
                >
                  <b>{+d.slice(8)}</b>
                  <span className="dots" aria-hidden>
                    {rows.slice(0, 4).map((m) => (
                      <i
                        key={m.key}
                        data-kind={m.kind}
                        data-late={m.late || undefined}
                      />
                    ))}
                  </span>
                  <span className="lines" aria-hidden>
                    {rows.slice(0, 3).map((m) => (
                      <em
                        key={m.key}
                        data-kind={m.kind}
                        data-late={m.late || undefined}
                      >
                        {m.time && <small>{m.time}</small>} {m.name}
                      </em>
                    ))}
                    {rows.length > 3 && <small>+{rows.length - 3}</small>}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
        <section
          className="panel day scroll"
          key={day}
          aria-label={dayLabel(day, now)}
        >
          <h2>
            <b>{+day.slice(8)}</b>
            <span>
              {weekday(day)}
              <small>{dayLabel(day, now)}</small>
            </span>
          </h2>
          {!list.length && <Quiet>{pick("没有安排", "Nothing planned")}</Quiet>}
          <ul>
            {list.map((m) => (
              <li key={m.key} className="mark">
                {m.tick ? (
                  <Tick
                    done={false}
                    square={m.kind === "task"}
                    disabled={!edit}
                    label={pick("完成 ", "Complete ") + m.name}
                    onClick={m.tick}
                  />
                ) : m.kind === "loan" ? (
                  <HandCoins size={17} aria-hidden />
                ) : m.kind === "reminder" ? (
                  <Bell size={16} aria-hidden />
                ) : (
                  <i className="bar" />
                )}
                <button className="words" onClick={m.open}>
                  <span>{m.name}</span>
                  <small data-late={m.late || undefined}>
                    {m.note ??
                      ([m.time, m.end].filter(Boolean).join(" – ") ||
                        pick("全天", "All day"))}
                    {m.repeats && (
                      <Loop size={12} aria-label={pick("重复", "Repeats")} />
                    )}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
      {dialog}
    </div>
  );
}

const units: Repeat["unit"][] = ["day", "week", "month", "year"];
export function EventSheet({
  id,
  day,
  close,
}: {
  id?: string;
  day?: string;
  close: () => void;
}) {
  const { engine, edit, today, toast, now } = useApp();
  useVersion();
  const row = id ? engine.get<ScheduleEntry>("schedule", id) : undefined;
  const [start] = useState(() => {
    if (row) {
      const { title, body, day, time, endDay, endTime, minutesBefore } =
        currentSlot(row);
      return {
        kind: row.kind,
        title,
        body,
        day,
        time,
        endDay,
        endTime,
        minutesBefore,
        repeat: row.repeat,
        noteIds: row.noteIds,
      };
    }
    return {
      kind: "event" as ScheduleEntry["kind"],
      title: "",
      body: "",
      day: day ?? today,
      time: undefined as string | undefined,
      endDay: undefined as string | undefined,
      endTime: undefined as string | undefined,
      minutesBefore: [] as number[],
      repeat: undefined as Repeat | undefined,
      noteIds: undefined as string[] | undefined,
    };
  });
  const [f, set] = useState(start);
  const [once, setOnce] = useState(!!row?.once);
  const [finish, dialog] = useComplete();
  const leave = useLeave();
  if (id && (!row || row.deleted)) return null;
  const patch = (p: Partial<typeof f>) => set({ ...f, ...p });
  const dirty =
    JSON.stringify(f) !== JSON.stringify(start) || once !== !!row?.once;
  const badEnd =
    (!!f.endDay && f.endDay < f.day) ||
    (!!f.endTime &&
      !(f.endDay && f.endDay > f.day) &&
      (!f.time || f.endTime <= f.time));
  const badUntil = !!f.repeat?.until && f.repeat.until < f.day;
  const valid = !!f.title.trim() && !!f.day && !badEnd && !badUntil;
  const draft: ScheduleEntry = {
    id: id ?? "",
    created: row?.created ?? 0,
    kind: f.kind,
    title: f.title.trim(),
    body: f.body,
    day: f.day,
    time: f.time || undefined,
    endDay:
      f.kind === "event" && f.endDay && f.endDay !== f.day
        ? f.endDay
        : undefined,
    endTime: f.kind === "event" ? f.endTime || undefined : undefined,
    minutesBefore: f.minutesBefore,
    repeat: f.repeat,
  };
  const clash =
    f.kind === "event" && f.time && valid && dirty
      ? conflicts(live(engine.list<ScheduleEntry>("schedule")), draft)
      : [];
  function save() {
    if (!valid) return;
    if (row) {
      const { id: _, created: __, kind, ...fields } = draft;
      engine.change<ScheduleEntry>("schedule", row.id, (x) => {
        x.kind = kind;
        if (kind === "event") {
          delete x.next;
          delete x.once;
        }
        editEntry(x, fields as Appointment & { repeat?: Repeat }, once);
        if (f.noteIds) x.noteIds = f.noteIds;
      });
    } else
      engine.put("schedule", {
        ...draft,
        id: uid(),
        created: Date.now(),
        ...(f.noteIds ? { noteIds: f.noteIds } : {}),
      } as ScheduleEntry);
    leave();
  }
  const reminders: [number, string][] = [
    [-1, pick("不提醒", "No reminder")],
    [0, pick("准时", "On time")],
    [10, pick("提前 10 分钟", "10 minutes before")],
    [30, pick("提前 30 分钟", "30 minutes before")],
    [60, pick("提前 1 小时", "1 hour before")],
    [1440, pick("提前一天", "1 day before")],
  ];
  const before = f.minutesBefore[0] ?? -1;
  if (!reminders.some(([m]) => m === before))
    reminders.push([
      before,
      pick(`提前 ${before} 分钟`, `${before} minutes before`),
    ]);
  return (
    <Sheet
      title={
        !row
          ? pick("新建日程", "New event")
          : f.kind === "event"
            ? pick("日程", "Event")
            : pick("提醒", "Reminder")
      }
      onClose={close}
      dirty={dirty}
      foot={
        edit && (
          <>
            {row && (
              <button
                className="subtle danger"
                onClick={() => {
                  setDeleted(engine, "schedule", row.id);
                  toast(pick("已移至回收站", "Moved to trash"), () =>
                    setDeleted(engine, "schedule", row.id, false),
                  );
                  leave();
                }}
              >
                <Trash2 size={16} />
                {pick("删除", "Delete")}
              </button>
            )}
            <span className="gap" />
            {row?.kind === "reminder" && !row.completed && !dirty && (
              <button className="subtle" onClick={() => finish(row)}>
                <Check size={16} />
                {pick("完成", "Complete")}
              </button>
            )}
            <button
              className="primary"
              disabled={!valid || (!!row && !dirty)}
              onClick={save}
            >
              {row ? pick("保存", "Save") : pick("创建", "Create")}
            </button>
          </>
        )
      }
    >
      <fieldset disabled={!edit} className="form">
        <Grow
          className="title"
          autoFocus={!row}
          aria-label={pick("名称", "Title")}
          placeholder={pick("名称", "Title")}
          value={f.title}
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
          onChange={(v) => patch({ title: v.replace(/\n/g, " ") })}
        />
        {!row?.completed && (
          <Tabs
            className="small"
            label={pick("类型", "Type")}
            value={f.kind}
            onChange={(kind) => edit && patch({ kind })}
            options={[
              {
                id: "event",
                name: (
                  <>
                    <CalendarDays size={15} /> {pick("日程", "Event")}
                  </>
                ),
              },
              {
                id: "reminder",
                name: (
                  <>
                    <Bell size={15} /> {pick("提醒", "Reminder")}
                  </>
                ),
              },
            ]}
          />
        )}
        {row?.completed && (
          <small>
            <SquareCheck size={14} />{" "}
            {pick("完成于 ", "Completed ") +
              dayLabel(localDay(row.completed), now)}
          </small>
        )}
        <div className="row wrap">
          <label className="named">
            {f.kind === "event" ? pick("开始", "Starts") : pick("日期", "Date")}
            <input
              type="date"
              className="field"
              required
              value={f.day}
              onChange={(e) => patch({ day: e.target.value })}
            />
          </label>
          <input
            type="time"
            className="field"
            aria-label={pick("开始时间", "Start time")}
            value={f.time ?? ""}
            onChange={(e) =>
              patch({
                time: e.target.value || undefined,
                ...(e.target.value ? {} : { endTime: undefined }),
              })
            }
          />
        </div>
        {f.kind === "event" && (
          <div className="row wrap">
            <label className="named">
              {pick("结束", "Ends")}
              <input
                type="date"
                className="field"
                aria-invalid={badEnd || undefined}
                value={f.endDay ?? f.day}
                min={f.day}
                onChange={(e) => patch({ endDay: e.target.value || undefined })}
              />
            </label>
            <input
              type="time"
              className="field"
              aria-label={pick("结束时间", "End time")}
              aria-invalid={badEnd || undefined}
              disabled={!f.time}
              value={f.endTime ?? ""}
              onChange={(e) => patch({ endTime: e.target.value || undefined })}
            />
          </div>
        )}
        {badEnd && (
          <small className="danger">
            {pick("结束要晚于开始", "The end must be after the start")}
          </small>
        )}
        <div className="row wrap">
          <Choice
            label={pick("重复", "Repeat")}
            value={f.repeat ? f.repeat.unit : ""}
            options={[
              ["", pick("不重复", "Doesn’t repeat")],
              ...units.map((u): [string, string] => [
                u,
                repeatLabel({ unit: u, interval: 1 }),
              ]),
            ]}
            onChange={(u) =>
              patch({
                repeat: u
                  ? {
                      unit: u as Repeat["unit"],
                      interval: f.repeat?.interval ?? 1,
                      ...(f.repeat?.until ? { until: f.repeat.until } : {}),
                    }
                  : undefined,
              })
            }
          />
          {f.repeat && (
            <label className="named">
              {pick("每", "Every")}
              <input
                type="number"
                inputMode="numeric"
                className="field short"
                min={1}
                max={999}
                value={f.repeat.interval}
                onChange={(e) =>
                  patch({
                    repeat: {
                      ...f.repeat!,
                      interval: Math.min(
                        999,
                        Math.max(1, Math.floor(+e.target.value) || 1),
                      ),
                    },
                  })
                }
              />
              {unitLabel(f.repeat.unit, f.repeat.interval)}
            </label>
          )}
          {f.repeat && (
            <label className="named">
              {pick("直到", "Until")}
              <input
                type="date"
                className="field"
                min={f.day}
                aria-invalid={badUntil || undefined}
                value={f.repeat.until ?? ""}
                onChange={(e) => {
                  const { until: _, ...rest } = f.repeat!;
                  patch({
                    repeat: e.target.value
                      ? { ...rest, until: e.target.value }
                      : rest,
                  });
                }}
              />
            </label>
          )}
        </div>
        {f.time && (
          <Choice
            label={pick("提醒时间", "Alert")}
            value={before}
            options={reminders}
            onChange={(m) =>
              patch({
                minutesBefore:
                  m < 0
                    ? []
                    : [m, ...f.minutesBefore.slice(1).filter((x) => x !== m)],
              })
            }
          />
        )}
        {row?.kind === "reminder" &&
          f.kind === "reminder" &&
          row.repeat &&
          !row.completed && (
            <Switch
              label={pick("仅修改这一次", "Change only this one")}
              checked={once}
              onChange={setOnce}
            />
          )}
        {clash.length > 0 && (
          <small className="danger">
            {pick("时间冲突：", "Overlaps with ") +
              clash
                .slice(0, 3)
                .map((c) => c.title)
                .join(pick("、", ", "))}
          </small>
        )}
        <div className="body-box">
          <Grow
            min={3}
            aria-label={pick("备注", "Description")}
            placeholder={pick("备注", "Description")}
            value={f.body}
            onChange={(body) => patch({ body })}
          />
        </div>
        <Linked
          ids={f.noteIds ?? []}
          change={edit ? (noteIds) => patch({ noteIds }) : undefined}
        />
        {id && <LinkedMeetings of={(m) => m.eventId === id} />}
      </fieldset>
      {dialog}
    </Sheet>
  );
}
