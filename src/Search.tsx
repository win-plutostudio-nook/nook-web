import { Search as Glass } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import type { Kind } from "./api";
import { useApp } from "./app";
import { pick } from "./i18n";
import type { DailyItem, Entity, Note, Task } from "./model";
import { go } from "./nav";
import { nameOf, typeOf } from "./rows";
import { enter, Quiet, Sheet } from "./ui";

type Hit = { kind: Kind; id: string; name: string; day?: string };
export default function Search({ close }: { close: () => void }) {
  const { engine, open, today } = useApp();
  const [query, setQuery] = useState("");
  const needle = useDeferredValue(query.trim().toLowerCase());
  const hits = useMemo(() => {
    if (!needle) return [];
    const out: (Hit & { rank: number })[] = [];
    for (const kind of [
      "tasks",
      "notes",
      "schedule",
      "loans",
      "boards",
      "daily",
    ] as const)
      for (const row of engine.list<Entity>(kind)) {
        if (row.deleted) continue;
        const name = nameOf(kind, row);
        const at = name.toLowerCase().indexOf(needle);
        const body = kind === "boards" ? "" : ((row as Note).body ?? "");
        if (at < 0 && !body.toLowerCase().includes(needle)) continue;
        out.push({
          kind,
          id: row.id,
          name,
          day: (row as DailyItem).day,
          rank: at === 0 ? 0 : at > 0 ? 1 : (row as Task).archived ? 3 : 2,
        });
      }
    return out.sort((a, b) => a.rank - b.rank).slice(0, 60);
  }, [needle, engine]);
  function pickHit(h: Hit) {
    if (h.kind === "tasks") open({ kind: "task", id: h.id });
    else if (h.kind === "schedule") open({ kind: "event", id: h.id });
    else if (h.kind === "loans") open({ kind: "loan", id: h.id });
    else if (h.kind === "notes") go("notes", h.id);
    else if (h.kind === "boards") go("boards", h.id);
    else
      go(
        h.day! >= today ? "today" : "calendar",
        h.day! >= today ? undefined : h.day,
      );
  }
  return (
    <Sheet title={pick("搜索", "Search")} onClose={close}>
      <label className="find">
        <Glass size={17} aria-hidden />
        <input
          autoFocus
          type="search"
          aria-label={pick("搜索", "Search")}
          placeholder={pick(
            "任务、随记、日程、还款、白板",
            "Tasks, notes, events, repayments, boards",
          )}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => enter(e) && hits[0] && pickHit(hits[0])}
        />
      </label>
      <div className="menu results">
        {hits.map((h) => (
          <button key={h.kind + h.id} onClick={() => pickHit(h)}>
            <small className="kind">{typeOf(h.kind)}</small>
            <span>{h.name}</span>
          </button>
        ))}
        {needle && !hits.length && (
          <Quiet>{pick("没有匹配项", "No matches")}</Quiet>
        )}
      </div>
    </Sheet>
  );
}
