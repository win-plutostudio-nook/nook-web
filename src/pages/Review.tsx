import {
  CalendarDays,
  CalendarX2,
  ChevronRight,
  FileText,
  HandCoins,
  ListChecks,
  Paperclip,
  Presentation,
  SquareCheckBig,
  Trash2,
} from "lucide-react";
import type { Plan } from "nook-ai-core/ai/operations";
import { useEffect, useRef, useState } from "react";
import { read } from "../drawing/scene";
import { money, totals } from "../finance";
import { pick } from "../i18n";
import {
  areaName,
  localDay,
  stageName,
  time,
  type Appointment,
  type Board,
  type Installment,
  type Loan,
  type ScheduleEntry,
} from "../model";
import { at, currentSlot } from "../planner";
import { enter, Grow } from "../ui";
import { repeatLabel, weekday } from "../when";

// What the AI wants to change, in full, before any of it happens. The facts
// shown are the desktop app's own.
type Row = Plan["rows"][number];
type Item = Row["after"];
export type Decision = { selected: string[]; reason?: string };

const isLoan = (x?: Item) => !!x && "installments" in x;
const isBoard = (x?: Item) => !!x && "scene" in x;
const isEntry = (x?: Item) => !!x && "minutesBefore" in x;
const loanOf = (x?: Item) => (isLoan(x) ? (x as Loan) : undefined);
const boardOf = (x?: Item) => (isBoard(x) ? (x as Board) : undefined);
const entryOf = (x?: Item) => (isEntry(x) ? (x as ScheduleEntry) : undefined);

function titleOf(x: Item): string {
  const loan = loanOf(x);
  const entry = entryOf(x);
  if (loan) return loan.platform + " · " + loan.title;
  if (entry) return currentSlot(entry).title;
  if ("name" in x) return x.name;
  return (
    ("title" in x && x.title) ||
    ("body" in x && x.body.split("\n")[0]) ||
    pick("无标题", "Untitled")
  );
}
export function KindIcon({ kind, size = 16 }: { kind: string; size?: number }) {
  const Icon =
    {
      task: SquareCheckBig,
      daily: ListChecks,
      loan: HandCoins,
      board: Presentation,
      schedule: CalendarDays,
    }[kind] ?? FileText;
  return <Icon size={size} aria-hidden />;
}
export const verb = (action: string) =>
  ({
    create: pick("新建", "Create"),
    update: pick("修改", "Edit"),
    archive: pick("归档", "Archive"),
    delete: pick("移至回收站", "Move to trash"),
  })[action] ?? action;

// Dates stay absolute here: a review may be read on a later day.
const date = (day: string) => day + " " + weekday(day);
const moment = (n: number) => date(localDay(n)) + " " + time(n);
function when(a: Appointment) {
  const end = [
    a.endDay && a.endDay !== a.day ? date(a.endDay) : "",
    a.endTime ?? "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    date(a.day) +
    (a.time ? " " + a.time : pick(" 全天", " all day")) +
    (end ? " → " + end : "")
  );
}
const alerts = (a: Appointment) =>
  [...a.minutesBefore]
    .sort((x, y) => y - x)
    .map((n) => moment(at(a.day, a.time) - n * 60000))
    .join("\n");
const repeats = (x: ScheduleEntry) =>
  x.repeat
    ? repeatLabel(x.repeat) +
      pick(" · 自 ", " · from ") +
      x.day +
      (x.repeat.until ? pick(" · 至 ", " · until ") + x.repeat.until : "")
    : "";
const alarm = (a: { daysBefore: number; time: string }) =>
  (a.daysBefore
    ? pick(
        `提前 ${a.daysBefore} 天 `,
        `${a.daysBefore} ${a.daysBefore === 1 ? "day" : "days"} before at `,
      )
    : pick("当天 ", "On the day at ")) + a.time;

function named(id: string, row: Row, plan: Plan) {
  const hit =
    row.references?.find((x) => x.id === id) ??
    plan.rows.find((r) => r.after.id === id)?.after ??
    plan.rows.flatMap((r) => r.linkedBefore ?? []).find((x) => x.id === id);
  // Two unnamed records must still be told apart.
  return hit ? titleOf(hit) : "#" + id.slice(0, 8);
}

function facts(x: Item | undefined, row: Row): Record<string, string> {
  if (!x) return {};
  const loan = loanOf(x);
  const board = boardOf(x);
  const entry = entryOf(x);
  if (board) return { [pick("名称", "Name")]: board.name };
  if (loan) {
    const sum = totals([{ ...loan, deleted: undefined }])[0];
    return {
      [pick("平台", "Platform")]: loan.platform,
      [pick("标题", "Title")]: loan.title,
      [pick("期数", "Installments")]: String(loan.installments.length),
      [pick("合计", "Total")]: sum ? money(sum.total, sum.currency) : "",
      [pick("已还", "Paid")]: sum?.paid ? money(sum.paid, sum.currency) : "",
      [pick("待还", "Remaining")]: sum
        ? money(sum.remaining, sum.currency) +
          (sum.estimated
            ? pick("（含估算 ", " (") +
              money(sum.estimated, sum.currency) +
              pick("）", " estimated)")
            : "")
        : "",
      [pick("提醒", "Alert")]: loan.alarm ? alarm(loan.alarm) : "",
      [pick("备注", "Notes")]: loan.body,
    };
  }
  if (entry) {
    const slot = currentSlot({ ...entry, once: undefined });
    const once = entry.once;
    return {
      [pick("类型", "Type")]:
        entry.kind === "event"
          ? pick("日程", "Event")
          : pick("提醒", "Reminder"),
      [pick("标题", "Title")]: entry.title,
      [pick("时间", "When")]: entry.completed ? "" : when(slot),
      [pick("重复", "Repeat")]: repeats(entry),
      [pick("提醒时间", "Alerts")]: entry.completed ? "" : alerts(slot),
      [pick("正文", "Text")]: entry.body,
      [pick("仅本次", "This time only")]: once
        ? [
            once.title,
            when(once),
            once.minutesBefore.length &&
              pick("提醒 ", "Alerts ") + alerts(once).replaceAll("\n", ", "),
            once.body,
          ]
            .filter(Boolean)
            .join("\n")
        : "",
      [pick("完成于", "Completed")]: entry.completed
        ? moment(entry.completed)
        : "",
    };
  }
  if ("day" in x && !("body" in x))
    return {
      [pick("标题", "Title")]: x.title,
      [pick("清单", "Daily list")]: date(x.day),
      [pick("状态", "Status")]: x.done
        ? pick("已完成", "Done")
        : pick("未完成", "Open"),
    };
  if (!("body" in x)) return {};
  const out: Record<string, string> = {
    [pick("标题", "Title")]: ("title" in x && x.title) || "",
    [pick("正文", "Text")]: x.body,
  };
  if (row.before && row.before.created !== row.after.created)
    out[pick("创建时间", "Created")] = moment(x.created);
  if ("stage" in x)
    Object.assign(out, {
      [pick("区域", "Area")]: areaName(x.area),
      [pick("优先级", "Priority")]: "P" + x.priority,
      [pick("状态", "Status")]: stageName(x.stage),
      [pick("完成于", "Completed")]: x.done ? moment(x.done) : "",
      [pick("截止", "Due")]: x.due
        ? x.dateOnly
          ? date(localDay(x.due))
          : moment(x.due)
        : "",
      [pick("提醒", "Alerts")]: [
        ...x.reminders.map((n) =>
          n
            ? pick(`提前 ${n} 分钟`, `${n} min before`)
            : pick("到期时", "When due"),
        ),
        ...(x.alarmTimes ?? []).map(alarm),
      ].join("\n"),
    });
  else if ("pinned" in x)
    out[pick("置顶", "Pinned")] = x.pinned ? pick("是", "Yes") : "";
  return out;
}
function changedFacts(row: Row) {
  const gone = row.action === "delete";
  const was = facts(row.before, row);
  const now = gone ? was : facts(row.after, row);
  return [...new Set([...Object.keys(was), ...Object.keys(now)])]
    .map((name) => ({ name, was: was[name] ?? "", now: now[name] ?? "" }))
    .filter((x) => x.was !== x.now);
}

type Change = { key: string; was?: string; now?: string };
// Removals come first: they are what a quick glance must not miss.
function compare(was: Map<string, string>, now: Map<string, string>): Change[] {
  const removed = [...was]
    .filter(([key]) => !now.has(key))
    .map(([key, text]) => ({ key, was: text }));
  const rest = [...now]
    .filter(([key, text]) => was.get(key) !== text)
    .map(([key, text]) => ({ key, was: was.get(key), now: text }));
  return [...removed, ...rest];
}
const installment = (x: Installment, currency: string) =>
  [
    date(x.day),
    money(x.amount, currency) +
      (x.estimated ? pick(" 估算", " estimated") : ""),
    x.paid
      ? pick("已还 ", "paid ") +
        money(x.paid, currency) +
        (x.paidAt ? pick(" 于 ", " on ") + moment(x.paidAt) : "")
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
function installments(row: Row) {
  const texts = (x?: Item) => {
    const loan = loanOf(x);
    return new Map(
      loan?.installments.map((i) => [i.id, installment(i, loan.currency)]),
    );
  };
  return row.action === "delete"
    ? []
    : compare(texts(row.before), texts(row.after));
}
function links(row: Row, plan: Plan) {
  // Deleting a record says nothing about each of its links.
  if (row.action === "delete") return [];
  const collect = (x?: Item) => {
    const out = new Map<string, string>();
    if (x && "noteIds" in x)
      for (const id of x.noteIds ?? []) out.set(id, named(id, row, plan));
    // The drawing itself holds resolved targets, unlike the requested changes.
    const board = boardOf(x);
    if (board)
      for (const { kind, value } of read(board.scene).items)
        if (
          value &&
          (kind === "task" || kind === "note" || kind === "schedule")
        )
          out.set(value, named(value, row, plan));
    return out;
  };
  return compare(collect(row.before), collect(row.after));
}
function Changes({ name, rows }: { name: string; rows: Change[] }) {
  if (!rows.length) return null;
  return (
    <section className="plan-list">
      <h4>
        {name} {rows.length}
      </h4>
      <ul>
        {rows.map((x) => (
          <li key={x.key} data-gone={x.now === undefined || undefined}>
            {x.was !== undefined && <del>{x.was}</del>}
            {x.now !== undefined && <ins>{x.now}</ins>}
          </li>
        ))}
      </ul>
    </section>
  );
}
/** What a new event says besides its time, like "time not fixed yet". */
const noteOf = (row: Row) =>
  (row.action === "create" && entryOf(row.after)?.body.trim()) || "";
function Details({ row, plan }: { row: Row; plan: Plan }) {
  const before = entryOf(row.before);
  const after = entryOf(row.after);
  const finished =
    before &&
    after &&
    (after.history?.length ?? 0) > (before.history?.length ?? 0);
  return (
    <div className="plan-facts">
      {finished && (
        <p>
          <b>{pick("完成本次", "Complete")}</b> {when(currentSlot(before))}
          <br />
          <b>{pick("下次", "Next")}</b>{" "}
          {after.completed
            ? pick("无，提醒结束", "None, the reminder ends")
            : when(currentSlot(after))}
        </p>
      )}
      {changedFacts(row)
        // Already in full above.
        .filter((x) => !noteOf(row) || x.name !== pick("正文", "Text"))
        .map((x) => (
          <div key={x.name}>
            <small>{x.name}</small>
            <span>
              {x.was && <del>{x.was}</del>}
              <ins>{x.now || "—"}</ins>
            </span>
          </div>
        ))}
      <Changes
        name={pick("各期明细", "Installment details")}
        rows={installments(row)}
      />
      <Changes name={pick("关联", "Links")} rows={links(row, plan)} />
      {row.dependsOn?.map((id) => {
        const needed = plan.rows.find((x) => x.id === id);
        return (
          needed && (
            <small key={id}>
              {pick("需要同时应用：", "Also needs: ") + titleOf(needed.after)}
            </small>
          )
        );
      })}
    </div>
  );
}
/** Conflicts and records going to the trash: never inside a closed section. */
function Notices({ row }: { row: Row }) {
  const clash = row.conflicts ?? [];
  const sources = row.sources ?? [];
  return (
    <>
      {clash.length > 0 && (
        <div className="plan-notice">
          <h4>
            <CalendarX2 size={15} aria-hidden />
            {pick(
              "时间冲突",
              clash.length === 1 ? "Time conflict" : "Time conflicts",
            )}
          </h4>
          <ul>
            {clash.map((title, i) => (
              <li key={i}>{title}</li>
            ))}
          </ul>
        </div>
      )}
      {sources.length > 0 && (
        <div className="plan-notice">
          <h4>
            <Trash2 size={15} aria-hidden />
            {pick(
              "原记录移至回收站",
              sources.length === 1
                ? "Original moves to trash"
                : "Originals move to trash",
            )}
          </h4>
          <ul>
            {sources.map((x) => {
              const files = "files" in x ? x.files : [];
              const entry = entryOf(x);
              const left = !entry &&
                isLoan(row.after) && [
                  x.body.trim() && pick("正文", "text"),
                  x.noteIds?.length && pick("随记关联", "note links"),
                ];
              const lost = [
                ...(left || []),
                ...files.map((f) => f.name),
              ].filter(Boolean);
              return (
                <li key={x.id}>
                  {titleOf(x)}
                  {entry?.repeat && (
                    <small>
                      {repeats(entry) + pick("（整个系列）", " (whole series)")}
                    </small>
                  )}
                  {!!entry?.history?.length && (
                    <small>
                      {pick(
                        `${entry.history.length} 条完成记录`,
                        `${entry.history.length} past completions`,
                      )}
                    </small>
                  )}
                  {lost.length > 0 && (
                    <small className="danger">
                      <Paperclip size={12} aria-hidden />{" "}
                      {pick("不会转移：", "Not carried over: ") +
                        lost.join(pick("、", ", "))}
                    </small>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </>
  );
}
/** One more thing worth seeing before the details are opened. */
function hint(row: Row) {
  const x = row.after;
  if (row.amount !== undefined && row.currency)
    return money(Math.round(row.amount * 100), row.currency);
  const entry = entryOf(x);
  if (entry) return entry.completed ? "" : when(currentSlot(entry));
  if ("due" in x && x.due) return localDay(x.due);
  if (row.kind === "daily" && "day" in x) {
    const was = row.before && "day" in row.before ? row.before.day : x.day;
    return (was !== x.day ? was + " → " : "") + x.day;
  }
  return "";
}

export default function Review({
  plan,
  decide,
}: {
  plan: Plan;
  decide: (d: Decision) => void;
}) {
  const { rows } = plan;
  const single = rows.length === 1;
  const all = rows.map((r) => r.id);
  const [ids, select] = useState(all);
  const [telling, tell] = useState(false);
  const [reason, setReason] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const every = useRef<HTMLInputElement>(null);
  useEffect(() => {
    box.current!.focus({ preventScroll: true });
    void box.current!.scrollIntoView({ block: "nearest" });
    void box.current!.scrollIntoView({ block: "start" });
  }, []);
  useEffect(() => {
    if (every.current)
      every.current.indeterminate = ids.length > 0 && ids.length < all.length;
  });
  function toggle(row: Row, on: boolean) {
    const next = new Set(ids);
    // What a row needs comes with it, and goes with what it needs.
    const visit = (r: Row) => {
      if (on) next.add(r.id);
      else next.delete(r.id);
      for (const other of rows)
        if (
          (on
            ? r.dependsOn?.includes(other.id)
            : other.dependsOn?.includes(r.id)) &&
          next.has(other.id) !== on
        )
          visit(other);
    };
    visit(row);
    select(all.filter((id) => next.has(id)));
  }
  const reject = () =>
    decide({ selected: [], reason: reason.trim() || undefined });
  return (
    <div
      ref={box}
      tabIndex={-1}
      className="review"
      role="group"
      aria-label={pick("确认更改", "Review changes")}
    >
      <label className="review-head">
        {!single && (
          <input
            ref={every}
            type="checkbox"
            aria-label={pick("全选", "Select all")}
            checked={ids.length === all.length}
            onChange={(e) => select(e.target.checked ? all : [])}
          />
        )}
        <b>
          {single
            ? pick("应用这项更改？", "Apply this change?")
            : pick(
                `应用 ${rows.length} 项更改？`,
                `Apply ${rows.length} changes?`,
              )}
        </b>
      </label>
      <ul>
        {rows.map((row) => {
          const title = titleOf(row.after);
          const on = ids.includes(row.id);
          return (
            <li key={row.id} data-off={!on || undefined}>
              {!single && (
                <label className="review-pick">
                  <input
                    type="checkbox"
                    aria-label={verb(row.action) + " " + title}
                    checked={on}
                    onChange={(e) => toggle(row, e.target.checked)}
                  />
                </label>
              )}
              <div>
                <details open={single}>
                  <summary>
                    <KindIcon kind={row.kind} />
                    <span>
                      <small
                        className={row.action === "delete" ? "danger" : ""}
                      >
                        {verb(row.action)}
                      </small>{" "}
                      <b>{title}</b>
                      <small className="hint">{hint(row)}</small>
                      {noteOf(row) && (
                        <span className="note">{noteOf(row)}</span>
                      )}
                    </span>
                    <ChevronRight size={15} className="turn" aria-hidden />
                  </summary>
                  <Details row={row} plan={plan} />
                </details>
                <Notices row={row} />
              </div>
            </li>
          );
        })}
      </ul>
      {telling ? (
        <footer>
          <Grow
            className="field"
            autoFocus
            aria-label={pick("修改意见", "What to change")}
            placeholder={pick("要改什么？", "What should change?")}
            value={reason}
            onChange={setReason}
            onKeyDown={(e) => {
              if (e.key === "Escape") tell(false);
              if (
                enter(e) &&
                !e.shiftKey &&
                reason.trim() &&
                matchMedia("(pointer: fine)").matches
              ) {
                e.preventDefault();
                reject();
              }
            }}
          />
          <button
            type="button"
            className="subtle"
            onClick={() => {
              tell(false);
              setReason("");
            }}
          >
            {pick("返回", "Back")}
          </button>
          <button
            type="button"
            className="primary"
            disabled={!reason.trim()}
            onClick={reject}
          >
            {pick("发送意见", "Send feedback")}
          </button>
        </footer>
      ) : (
        <footer>
          <button type="button" className="subtle" onClick={() => tell(true)}>
            {pick("提意见", "Feedback")}
          </button>
          <button type="button" className="subtle" onClick={reject}>
            {pick("不应用", "Decline")}
          </button>
          <button
            type="button"
            className="primary"
            disabled={!ids.length}
            onClick={() => decide({ selected: ids })}
          >
            {single
              ? pick("应用", "Apply")
              : pick(`应用 ${ids.length} 项`, `Apply ${ids.length}`)}
          </button>
        </footer>
      )}
    </div>
  );
}
