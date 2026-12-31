import { Repeat as Loop } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useApp } from "../app";
import { pick } from "../i18n";
import type { ScheduleEntry } from "../model";
import { complete, nextDates } from "../planner";
import { Sheet, useLeave } from "../ui";
import { dayLabel, weekday } from "../when";

/** Finishing a repeating reminder late may need to know when the next one is. */
export function useComplete(): [(e: ScheduleEntry) => void, ReactNode] {
  const { engine, now, toast } = useApp();
  const [asking, ask] = useState<ScheduleEntry>();
  function finish(e: ScheduleEntry, reset = false) {
    const before = structuredClone(e);
    engine.change<ScheduleEntry>("schedule", e.id, (x) =>
      complete(x, Date.now(), reset),
    );
    toast(pick("已完成", "Completed"), () => engine.put("schedule", before));
  }
  const dates = asking && nextDates(asking, now);
  return [
    (e) => (nextDates(e, Date.now()).ask ? ask(e) : finish(e)),
    asking && dates && (
      <Next
        dates={dates}
        close={() => ask(undefined)}
        choose={(reset) => finish(asking, reset)}
      />
    ),
  ];
}
function Next({
  dates,
  choose,
  close,
}: {
  dates: { keep?: string; reset?: string };
  choose: (reset: boolean) => void;
  close: () => void;
}) {
  const { now } = useApp();
  const leave = useLeave();
  const label = (d?: string) =>
    d ? dayLabel(d, now) + " " + weekday(d) : pick("不再重复", "No more");
  return (
    <Sheet title={pick("下次提醒", "Next reminder")} onClose={close}>
      <div className="menu">
        {[false, true].map((reset) => (
          <button
            key={String(reset)}
            onClick={() => {
              choose(reset);
              leave();
            }}
          >
            <Loop size={18} />
            {label(reset ? dates.reset : dates.keep)}
            <small>
              {reset
                ? pick("从今天起算", "Counting from today")
                : pick("按原计划", "As planned")}
            </small>
          </button>
        ))}
      </div>
    </Sheet>
  );
}
