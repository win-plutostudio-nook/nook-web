import { Archive, Check, Eye, Flag, Pencil, Trash2, X } from "lucide-react";
import { useState } from "react";
import { useApp, useVersion } from "../app";
import { AddFile, dropFiles, FileList } from "../Files";
import { pick } from "../i18n";
import Markdown, { flip } from "../Markdown";
import {
  localDay,
  monthDay,
  move,
  stageName,
  areaName,
  stages,
  time,
  type Area,
  type Attachment,
  type Stage,
  type Task,
} from "../model";
import { setDeleted } from "../rows";
import { Choice, Grow, Sheet, Tabs, useLeave } from "../ui";
import { Linked, LinkedMeetings } from "./Linked";

/** Saves as you type; there is nothing to confirm. */
export default function TaskSheet({
  id,
  close,
}: {
  id: string;
  close: () => void;
}) {
  const app = useApp();
  const { engine, edit, toast, now } = app;
  useVersion();
  const t = engine.get<Task>("tasks", id);
  const leave = useLeave();
  const [writing, write] = useState(false);
  if (!t || t.deleted) return null;
  const change = (fn: (t: Task) => void) =>
    engine.change<Task>("tasks", id, fn);
  const day = t.due ? localDay(t.due) : "";
  const clock = t.due && !t.dateOnly ? time(t.due) : "";
  function due(day: string, clock: string) {
    const at = new Date(day + "T" + (clock || "23:59:59.999")).getTime();
    if (day && (!Number.isFinite(at) || at < 0 || at > 253402300799999)) return;
    change((x) => {
      if (!day) {
        delete x.due;
        delete x.dateOnly;
        delete x.alarmTimes;
        x.reminders = [];
        return;
      }
      x.due = at;
      x.dateOnly = !clock;
      if (!clock) x.reminders = [];
    });
  }
  const offsets: [number, string][] = [
    [-1, pick("不提醒", "No reminder")],
    [0, pick("到期时", "When due")],
    [10, pick("提前 10 分钟", "10 minutes before")],
    [60, pick("提前 1 小时", "1 hour before")],
    [1440, pick("提前一天", "1 day before")],
  ];
  const [first] = t.reminders;
  if (first !== undefined && !offsets.some(([m]) => m === first))
    offsets.push([
      first,
      pick(`提前 ${first} 分钟`, `${first} minutes before`),
    ]);
  const reading = !!t.body && !writing;
  return (
    <Sheet
      title={pick("任务", "Task")}
      onClose={close}
      foot={
        edit && (
          <>
            <button
              className="subtle danger"
              onClick={() => {
                setDeleted(engine, "tasks", id);
                toast(pick("已移至回收站", "Moved to trash"), () =>
                  setDeleted(engine, "tasks", id, false),
                );
                leave();
              }}
            >
              <Trash2 size={16} />
              {pick("删除", "Delete")}
            </button>
            {!t.archived && t.stage !== "todo" && t.stage !== "doing" && (
              <button
                className="subtle"
                onClick={() => {
                  change((x) => void (x.archived = Date.now()));
                  toast(pick("已归档", "Archived"), () =>
                    change((x) => void delete x.archived),
                  );
                  leave();
                }}
              >
                <Archive size={16} />
                {pick("归档", "Archive")}
              </button>
            )}
            <span className="gap" />
            {t.stage !== "done" && (
              <button
                className="primary"
                onClick={() => {
                  change((x) => move(x, "done"));
                  leave();
                }}
              >
                <Check size={17} />
                {pick("完成", "Complete")}
              </button>
            )}
          </>
        )
      }
    >
      <fieldset disabled={!edit} className="form">
        <Grow
          className="title"
          aria-label={pick("任务名称", "Task title")}
          placeholder={pick("任务名称", "Task title")}
          value={t.title}
          onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
          onChange={(v) =>
            change((x) => void (x.title = v.replace(/\n/g, " ")))
          }
        />
        <Tabs
          className="small wrap"
          label={pick("任务状态", "Status")}
          value={t.stage}
          onChange={(s) => edit && change((x) => move(x, s))}
          options={(Object.keys(stages) as Stage[]).map((s) => ({
            id: s,
            name: (
              <>
                <i className="dot" data-stage={s} />
                {stageName(s)}
              </>
            ),
          }))}
        />
        <div className="row wrap">
          <Choice<Area>
            label={pick("区域", "Area")}
            value={t.area}
            options={[
              ["work", areaName("work")],
              ["life", areaName("life")],
            ]}
            onChange={(a) => change((x) => void (x.area = a))}
          />
          <Choice<Task["priority"]>
            label={pick("优先级", "Priority")}
            value={t.priority}
            options={[
              [0, "P0"],
              [1, "P1"],
              [2, "P2"],
              [3, "P3"],
            ]}
            onChange={(p) => change((x) => void (x.priority = p))}
          />
          <AddFile add={(f) => change((x) => void x.files.push(...f))} />
        </div>
        {t.stage !== "long" && (
          <div className="row wrap">
            <label className="named">
              {pick("截止", "Due")}
              <input
                type="date"
                className="field"
                value={day}
                onChange={(e) => due(e.target.value, clock)}
              />
            </label>
            {day && (
              <input
                type="time"
                className="field"
                aria-label={pick("截止时间", "Due time")}
                value={clock}
                onChange={(e) => due(day, e.target.value)}
              />
            )}
            {clock && (
              <Choice
                label={pick("提醒", "Reminder")}
                value={first ?? -1}
                options={offsets}
                onChange={(m) =>
                  change((x) => {
                    x.reminders =
                      m < 0
                        ? []
                        : [m, ...x.reminders.slice(1).filter((n) => n !== m)];
                  })
                }
              />
            )}
            {day && (
              <button
                type="button"
                className="icon"
                aria-label={pick("移除截止日期", "Remove due date")}
                onClick={() => due("", "")}
              >
                <X size={16} />
              </button>
            )}
          </div>
        )}
        <div className="body-box">
          {reading ? (
            <Markdown
              body={t.body}
              onFlip={
                edit
                  ? (at) => change((x) => void (x.body = flip(x.body, at)))
                  : undefined
              }
            />
          ) : (
            <Grow
              min={4}
              aria-label={pick("任务备注", "Description")}
              placeholder={pick("添加描述", "Add a description")}
              value={t.body}
              onFocus={() => write(true)}
              onChange={(v) => change((x) => void (x.body = v))}
            />
          )}
          {edit && t.body && (
            <button
              type="button"
              className="icon"
              aria-label={
                reading
                  ? pick("编辑描述", "Edit description")
                  : pick("预览", "Preview")
              }
              onClick={() => write(reading)}
            >
              {reading ? <Pencil size={16} /> : <Eye size={16} />}
            </button>
          )}
        </div>
        <FileList
          files={t.files}
          remove={
            edit
              ? (f: Attachment) => {
                  change(
                    (x) =>
                      void (x.files = x.files.filter((y) => y.id !== f.id)),
                  );
                  dropFiles(app, [f]);
                }
              : undefined
          }
        />
        <Linked
          ids={t.noteIds ?? []}
          change={
            edit ? (ids) => change((x) => void (x.noteIds = ids)) : undefined
          }
        />
        <LinkedMeetings of={(m) => m.actions.some((a) => a.taskId === t.id)} />
        {t.done && (
          <small>
            <Flag size={13} />{" "}
            {pick(
              `${monthDay(t.done, now)} ${time(t.done)} 完成`,
              `Completed ${monthDay(t.done, now)} ${time(t.done)}`,
            )}
          </small>
        )}
      </fieldset>
    </Sheet>
  );
}
