import { ArchiveRestore, Trash2, Undo2 } from "lucide-react";
import { useMemo, useState } from "react";
import type { Kind } from "../api";
import { useApp, useVersion } from "../app";
import { chatsOf, saveChat, type Chat } from "../chat";
import { pick } from "../i18n";
import { localDay, monthDay, type Task } from "../model";
import { purge, setDeleted, trashed, type Trashed } from "../rows";
import { Quiet, Sure, Tabs } from "../ui";

export default function Trash() {
  const { engine, edit, now, toast, open } = useApp();
  const version = useVersion();
  const [tab, setTab] = useState<"trash" | "archive">("trash");
  const bin = useMemo<Trashed[]>(
    () =>
      [
        ...trashed(engine),
        ...chatsOf(engine).flatMap((c) =>
          c.deleted
            ? {
                kind: "chats" as Kind,
                id: c.id,
                name: c.title,
                at: c.deleted,
                type: pick("对话", "Chat"),
              }
            : [],
        ),
      ].sort((a, b) => b.at - a.at),
    [engine, version],
  );
  const archive = useMemo(
    () =>
      engine
        .list<Task>("tasks")
        .filter((t) => t.archived && !t.deleted)
        .sort((a, b) => b.archived! - a.archived!),
    [engine, version],
  );
  function restore(r: Trashed) {
    if (r.kind === "chats") {
      const { deleted: _, ...rest } = chatsOf(engine).find(
        (c) => c.id === r.id,
      )!;
      saveChat(engine, rest as Chat);
    } else setDeleted(engine, r.kind, r.id, false);
    toast(pick("已恢复", "Restored"));
  }
  const when = (at: number) =>
    localDay(at) === localDay(now) ? pick("今天", "Today") : monthDay(at, now);
  return (
    <div className="page trash">
      <header className="page-head">
        <h1>
          {tab === "trash" ? pick("回收站", "Trash") : pick("归档", "Archive")}
        </h1>
        {tab === "trash" && edit && bin.length > 0 && (
          <Sure
            ask={pick(
              `永久删除 ${bin.length} 项`,
              `Delete ${bin.length} for good`,
            )}
            onSure={() => bin.forEach((r) => purge(engine, r.kind, r.id))}
          >
            <Trash2 size={16} />
            {pick("清空", "Empty")}
          </Sure>
        )}
      </header>
      <Tabs
        label={pick("回收站与归档", "Trash and archive")}
        value={tab}
        onChange={setTab}
        options={[
          { id: "trash", name: pick("回收站", "Trash") },
          { id: "archive", name: pick("归档", "Archive") },
        ]}
      />
      <ul className="panel scroll rows">
        {tab === "trash"
          ? bin.map((r) => (
              <li key={r.kind + r.id}>
                <small className="kind">{r.type}</small>
                <span>{r.name || pick("未命名", "Untitled")}</span>
                <time>{when(r.at)}</time>
                {edit && (
                  <>
                    <button
                      className="icon"
                      aria-label={pick("恢复 ", "Restore ") + r.name}
                      title={pick("恢复", "Restore")}
                      onClick={() => restore(r)}
                    >
                      <Undo2 size={17} />
                    </button>
                    <Sure
                      className="icon danger"
                      ask={pick("永久删除", "Delete")}
                      aria-label={
                        pick("永久删除 ", "Delete for good: ") + r.name
                      }
                      onSure={() => purge(engine, r.kind, r.id)}
                    >
                      <Trash2 size={17} />
                    </Sure>
                  </>
                )}
              </li>
            ))
          : archive.map((t) => (
              <li key={t.id}>
                <button
                  className="words"
                  onClick={() => open({ kind: "task", id: t.id })}
                >
                  <span>{t.title}</span>
                </button>
                <time>{when(t.done ?? t.archived!)}</time>
                {edit && (
                  <button
                    className="icon"
                    aria-label={pick("取消归档 ", "Unarchive ") + t.title}
                    title={pick("取消归档", "Unarchive")}
                    onClick={() => {
                      engine.change<Task>("tasks", t.id, (x) => {
                        delete x.archived;
                        // The desktop archives by completion date; start it afresh.
                        if (x.done) x.done = Date.now();
                      });
                      toast(pick("已放回看板", "Back on the board"));
                    }}
                  >
                    <ArchiveRestore size={17} />
                  </button>
                )}
              </li>
            ))}
        {!(tab === "trash" ? bin : archive).length && (
          <Quiet>{pick("空的", "Empty")}</Quiet>
        )}
      </ul>
    </div>
  );
}
