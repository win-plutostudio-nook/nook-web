import { AudioLines, Link2, X } from "lucide-react";
import { useRows } from "../app";
import { pick } from "../i18n";
import type { Meeting } from "../meetingTypes";
import type { Note } from "../model";
import { go } from "../nav";
import { digest } from "../noteDigest";
import { live } from "../rows";

/** The meetings a task came from, or an event was recorded in. */
export function LinkedMeetings({ of }: { of: (m: Meeting) => boolean }) {
  const meetings = live(useRows<Meeting>("meetings")).filter(of);
  if (!meetings.length) return null;
  return (
    <div className="linked">
      {meetings.map((m) => (
        <span key={m.id}>
          <AudioLines size={15} aria-hidden />
          <button type="button" onClick={() => go("meetings", m.id)}>
            {m.title || pick("未命名会议", "Untitled meeting")}
          </button>
        </span>
      ))}
    </div>
  );
}
export function Linked({
  ids,
  change,
}: {
  ids: string[];
  change?: (ids: string[]) => void;
}) {
  const notes = live(useRows<Note>("notes"));
  const linked = notes.filter((n) => ids.includes(n.id));
  const rest = notes.filter((n) => !ids.includes(n.id));
  if (!linked.length && (!change || !rest.length)) return null;
  return (
    <div className="linked">
      {linked.map((n) => (
        <span key={n.id}>
          <button type="button" onClick={() => go("notes", n.id)}>
            {digest(n).name}
          </button>
          {change && (
            <button
              type="button"
              aria-label={pick("取消关联 ", "Unlink ") + digest(n).name}
              onClick={() => change(ids.filter((x) => x !== n.id))}
            >
              <X size={14} />
            </button>
          )}
        </span>
      ))}
      {change && rest.length > 0 && (
        <label className="link-add">
          <Link2 size={15} aria-hidden />
          {pick("关联随记", "Link a note")}
          <select
            aria-label={pick("关联随记", "Link a note")}
            value=""
            onChange={(e) => e.target.value && change([...ids, e.target.value])}
          >
            <option value="" />
            {[...rest]
              .sort((a, b) => b.updated - a.updated)
              .slice(0, 100)
              .map((n) => (
                <option key={n.id} value={n.id}>
                  {digest(n).name.slice(0, 60)}
                </option>
              ))}
          </select>
        </label>
      )}
    </div>
  );
}
