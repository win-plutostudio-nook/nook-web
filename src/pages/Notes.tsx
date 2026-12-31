import {
  ArrowLeft,
  ArrowUp,
  Eye,
  NotebookPen,
  Pencil,
  Pin,
  PinOff,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useApp, useRows } from "../app";
import { AddFile, addFiles, dropFiles, FileList } from "../Files";
import { pick } from "../i18n";
import Markdown, { flip } from "../Markdown";
import {
  localDay,
  monthDay,
  note,
  time,
  type Attachment,
  type Note,
} from "../model";
import { go } from "../nav";
import { digest, excerpt } from "../noteDigest";
import { live, setDeleted } from "../rows";
import { Grow, Quiet } from "../ui";

const tagged = /(?:^|\s)#([\p{L}\p{N}_-]{1,30})(?=\s|$)/gu;
const tagsOf = (n: Note) => [...n.body.matchAll(tagged)].map((m) => m[1]);
type Draft = { body: string; files: Attachment[] };

export default function Notes({ id }: { id?: string }) {
  const { now, engine } = useApp();
  const rows = useRows<Note>("notes");
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string>();
  const needle = useDeferredValue(query.trim().toLowerCase());
  const notes = useMemo(
    () =>
      live(rows).sort((a, b) => +b.pinned - +a.pinned || b.updated - a.updated),
    [rows],
  );
  const tags = useMemo(() => {
    const seen = new Map<string, number>();
    for (const n of notes)
      for (const t of new Set(tagsOf(n))) seen.set(t, (seen.get(t) ?? 0) + 1);
    return [...seen]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 24)
      .map(([t]) => t);
  }, [notes]);
  const chosenTag = tag && tags.includes(tag) ? tag : undefined;
  const shown = notes.filter(
    (n) =>
      (!chosenTag || tagsOf(n).includes(chosenTag)) &&
      (!needle ||
        (
          (n.title ?? "") +
          "\n" +
          n.body +
          "\n" +
          n.files.map((f) => f.name).join("\n")
        )
          .toLowerCase()
          .includes(needle)),
  );
  const open = notes.find((n) => n.id === id);
  useEffect(() => {
    if (id && !open && engine.status.at) go("notes", undefined, true);
  }, [id, !open, engine.status.at]);
  return (
    <div className={"page notes" + (open ? " reading" : "")}>
      <div className="note-side">
        <header className="page-head">
          <h1>{pick("随记", "Notes")}</h1>
        </header>
        <Composer />
        <label className="find">
          <Search size={16} aria-hidden />
          <input
            type="search"
            aria-label={pick("搜索随记", "Search notes")}
            placeholder={pick("搜索随记", "Search notes")}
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
        {tags.length > 0 && (
          <div className="tags">
            {tags.map((t) => (
              <button
                key={t}
                aria-pressed={t === chosenTag}
                onClick={() => setTag(t === chosenTag ? undefined : t)}
              >
                #{t}
              </button>
            ))}
          </div>
        )}
        <ul className="note-list scroll">
          {shown.map((n) => {
            const { name } = digest(n);
            return (
              <li key={n.id}>
                <button
                  aria-current={n.id === id || undefined}
                  onClick={() => go("notes", n.id)}
                >
                  <b>{name}</b>
                  <time>
                    {n.pinned && (
                      <Pin size={13} aria-label={pick("已置顶", "Pinned")} />
                    )}
                    {localDay(n.updated) === localDay(now)
                      ? time(n.updated)
                      : monthDay(n.updated, now)}
                  </time>
                  <span>{excerpt(n, needle)}</span>
                </button>
              </li>
            );
          })}
          {!shown.length && (
            <Quiet icon={<NotebookPen size={24} />}>
              {needle || chosenTag
                ? pick("没有匹配项", "No matches")
                : pick("写下第一条随记", "Write your first note above")}
            </Quiet>
          )}
        </ul>
      </div>
      <div className="note-main panel">
        {open ? (
          <Reader key={open.id} n={open} />
        ) : (
          <Quiet icon={<NotebookPen size={26} />}>
            {pick("选择一条随记", "Choose a note")}
          </Quiet>
        )}
      </div>
    </div>
  );
}

function Composer() {
  const app = useApp();
  const { engine, edit } = app;
  // Half a thought survives leaving the page.
  const [draft, setDraft] = useState<Draft>(
    () => engine.setting<Draft>("draft") ?? { body: "", files: [] },
  );
  if (!edit) return null;
  function keep(next: Draft) {
    setDraft(next);
    engine.set("draft", next);
  }
  const ready = !!draft.body.trim() || draft.files.length > 0;
  function save() {
    if (!ready) return;
    engine.put("notes", { ...note(draft.body.trim()), files: draft.files });
    keep({ body: "", files: [] });
  }
  return (
    <form
      className="composer panel"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      onPaste={async (e) => {
        const files = [...e.clipboardData.files];
        if (!files.length) return;
        e.preventDefault();
        const added = await addFiles(app, files);
        const latest = engine.setting<Draft>("draft") ?? draft;
        keep({ ...latest, files: [...latest.files, ...added] });
      }}
    >
      <Grow
        aria-label={pick("新随记", "New note")}
        placeholder={pick("记下此刻", "Jot something down")}
        value={draft.body}
        onChange={(body) => keep({ ...draft, body })}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save();
        }}
      />
      <FileList
        files={draft.files}
        remove={(f) => {
          keep({ ...draft, files: draft.files.filter((x) => x.id !== f.id) });
          dropFiles(app, [f]);
        }}
      />
      <div className="row">
        <AddFile
          add={(f) => {
            const latest = engine.setting<Draft>("draft") ?? draft;
            keep({ ...latest, files: [...latest.files, ...f] });
          }}
        />
        <button
          className="primary round"
          disabled={!ready}
          aria-label={pick("保存随记", "Save note")}
        >
          <ArrowUp size={18} />
        </button>
      </div>
    </form>
  );
}

function Reader({ n }: { n: Note }) {
  const app = useApp();
  const { engine, edit, toast, now } = app;
  const [writing, write] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  const change = (fn: (n: Note) => void) =>
    engine.change<Note>("notes", n.id, (x) => {
      fn(x);
      x.updated = Date.now();
    });
  function trash() {
    setDeleted(engine, "notes", n.id);
    toast(pick("已移至回收站", "Moved to trash"), () =>
      setDeleted(engine, "notes", n.id, false),
    );
    go("notes", undefined, true);
  }
  return (
    <>
      <header className="note-head">
        <button
          className="icon only-narrow"
          aria-label={pick("返回", "Back")}
          onClick={() => go("notes", undefined, true)}
        >
          <ArrowLeft size={20} />
        </button>
        <time>
          {monthDay(n.updated, now)} {time(n.updated)}
        </time>
        {edit && (
          <>
            <AddFile add={(f) => change((x) => void x.files.push(...f))} />
            <button
              className="icon"
              aria-pressed={n.pinned}
              aria-label={
                n.pinned ? pick("取消置顶", "Unpin") : pick("置顶", "Pin")
              }
              title={n.pinned ? pick("取消置顶", "Unpin") : pick("置顶", "Pin")}
              onClick={() =>
                engine.change<Note>(
                  "notes",
                  n.id,
                  (x) => void (x.pinned = !x.pinned),
                )
              }
            >
              {n.pinned ? <PinOff size={18} /> : <Pin size={18} />}
            </button>
            <button
              className="icon"
              aria-label={pick("移至回收站", "Move to trash")}
              title={pick("移至回收站", "Move to trash")}
              onClick={trash}
            >
              <Trash2 size={18} />
            </button>
            <button
              className="icon"
              aria-pressed={writing}
              aria-label={writing ? pick("阅读", "Read") : pick("编辑", "Edit")}
              title={writing ? pick("阅读", "Read") : pick("编辑", "Edit")}
              onClick={() => write(!writing)}
            >
              {writing ? <Eye size={18} /> : <Pencil size={18} />}
            </button>
          </>
        )}
      </header>
      <div
        className="scroll note-body"
        ref={scroll}
        onDoubleClick={(e) => {
          if (edit && !writing && !(e.target as Element).closest("button,a"))
            write(true);
        }}
      >
        {writing ? (
          <>
            <Grow
              className="title"
              aria-label={pick("标题", "Title")}
              placeholder={pick("标题", "Title")}
              value={n.title ?? ""}
              onChange={(v) =>
                change((x) => {
                  const title = v.replace(/\n/g, " ");
                  if (title) x.title = title;
                  else delete x.title;
                })
              }
            />
            <Grow
              autoFocus
              min={12}
              aria-label={pick("正文", "Note text")}
              value={n.body}
              onChange={(v) => change((x) => void (x.body = v))}
            />
          </>
        ) : (
          <>
            {n.title && <h2 className="note-title">{n.title}</h2>}
            <Markdown
              body={n.body}
              onFlip={
                edit
                  ? (at) => change((x) => void (x.body = flip(x.body, at)))
                  : undefined
              }
            />
          </>
        )}
        <FileList
          files={n.files}
          remove={
            edit
              ? (f) => {
                  change(
                    (x) =>
                      void (x.files = x.files.filter((y) => y.id !== f.id)),
                  );
                  dropFiles(app, [f]);
                }
              : undefined
          }
        />
      </div>
    </>
  );
}
