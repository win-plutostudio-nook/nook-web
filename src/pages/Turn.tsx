import {
  ChevronRight,
  Copy,
  Globe,
  Paperclip,
  Search,
  Sparkles,
  SquarePen,
} from "lucide-react";
import { memo, useState } from "react";
import { useApp } from "../app";
import { said, type Msg } from "../chat";
import { sizeText } from "../Files";
import { pick } from "../i18n";
import Markdown from "../Markdown";
import { go } from "../nav";
import { KindIcon, verb } from "./Review";

// One question or answer, as either app saved it. Parts come from other
// versions too, so nothing about them is taken for granted.
type Applied = {
  id?: string;
  kind: string;
  action: string;
  title: string;
  applied: boolean;
};
type Tool = {
  type: string;
  key: string;
  name?: string;
  input?: unknown;
  output?: string;
  state?: "run" | "ask" | "done" | "error" | "no";
  grouped?: boolean;
  /** Stopped while it ran: whether it was saved is not known here. */
  interrupted?: boolean;
  receipt?: { selected: number; total: number; rows?: Applied[] };
};
export type Attached = { name: string; type?: string; size?: number };
const partsOf = (m: Msg) =>
  (Array.isArray(m.parts) ? m.parts : []).filter((p) => !!p);
const toolsOf = (m: Msg) =>
  partsOf(m).filter((p) => p.type === "tool") as Tool[];
const changes = (name = "") => /^(mutate|create)_/.test(name);
/** Something was, or may have been, written, so asking again could write it twice. */
export const wrote = (m: Msg) =>
  toolsOf(m).some(
    (t) => t.receipt?.selected || (t.interrupted && changes(t.name)),
  );
export const receipts = (m: Msg) => toolsOf(m).filter((t) => t.receipt).length;
/** A message whose run is over: nothing in it is still going on. */
export const settled = (m: Msg): Msg => ({
  ...m,
  parts: partsOf(m).map((p) => {
    if (p.type !== "tool") return p;
    // A review is over with its run, and holds whole records.
    const { preview: _, ...rest } = p as Tool & { preview?: unknown };
    if (rest.state === "ask") return { ...rest, state: "no" };
    return rest.state === "run"
      ? { ...rest, state: "error", interrupted: true }
      : rest;
  }),
});
export const hasContent = (m: Msg) => !!said(m).trim() || toolsOf(m).length > 0;
export const filesOf = (m: Msg) =>
  Array.isArray(m.files) ? (m.files as Attached[]) : [];
/** Names alone, until the contents are saved with the chat. */
export const attachedOf = (m: Msg): Attached[] => {
  const list = filesOf(m).length ? m.files : m.attached;
  return Array.isArray(list)
    ? (list as Attached[]).filter((f) => typeof f?.name === "string")
    : [];
};

type Cite = { url: string; title?: string };
function sources(m: Msg) {
  const found = new Map<string, string>();
  for (const p of partsOf(m) as { cites?: Cite[] }[])
    for (const c of Array.isArray(p.cites) ? p.cites : [])
      if (/^https?:/i.test(c?.url) && URL.canParse(c.url))
        found.set(
          c.url,
          found.get(c.url) || c.title || new URL(c.url).hostname,
        );
  return [...found];
}

/** Opens a record of the user's own, if it is still there. */
function useRecord() {
  const { engine, open, toast } = useApp();
  return (kind: string, id: string) => {
    const at = {
      task: "tasks",
      note: "notes",
      board: "boards",
      schedule: "schedule",
      loan: "loans",
    } as const;
    if (!Object.hasOwn(at, kind)) return;
    const k = kind as keyof typeof at;
    const row = engine.get(at[k], id);
    if (!row || row.deleted)
      return toast(pick("这条记录已不在", "This record is gone"));
    if (k === "note" || k === "board") go(at[k] as "notes" | "boards", id);
    else open({ kind: k === "schedule" ? "event" : k, id });
  };
}

const toolNames: Record<string, [string, string]> = {
  search_nook: ["搜索 Nook", "Searched Nook"],
  get_nook: ["读取详情", "Read details"],
  list_attachments: ["查看附件", "Listed files"],
  get_current_time: ["查看时间", "Checked the time"],
  get_calendar_availability: ["查看空闲时间", "Checked availability"],
  search_meetings: ["搜索会议", "Searched meetings"],
  get_meeting: ["读取会议", "Read a meeting"],
  get_workspace_summary: ["查看概况", "Checked the overview"],
  web_search: ["联网搜索", "Searched the web"],
  mutate_nook: ["更改记录", "Changes"],
  create_task: ["新建任务", "New task"],
  create_note: ["新建随记", "New note"],
};
// A newer version may have saved one that is not known here.
const toolName = (name = "") =>
  Object.hasOwn(toolNames, name)
    ? pick(...toolNames[name])
    : pick("使用工具", "Used a tool");

function ToolLine({ t }: { t: Tool }) {
  const record = useRecord();
  if (t.grouped) return null;
  const input = (t.input ?? {}) as Record<string, unknown>;
  const subject = [input.query, input.title].find(
    (x) => typeof x === "string" && x,
  ) as string | undefined;
  const Icon =
    t.name === "web_search" ? Globe : changes(t.name) ? SquarePen : Search;
  const { receipt } = t;
  const status = receipt
    ? receipt.selected === receipt.total
      ? pick(`已应用 ${receipt.total} 项`, `Applied ${receipt.total}`)
      : pick(
          `已应用 ${receipt.selected} / ${receipt.total} 项`,
          `Applied ${receipt.selected} of ${receipt.total}`,
        )
    : t.interrupted
      ? changes(t.name)
        ? pick(
            "已中断，请检查是否已保存",
            "Interrupted. Check if it was saved.",
          )
        : pick("已中断", "Interrupted")
      : t.state === "error"
        ? pick("未完成", "Failed")
        : t.state === "no"
          ? pick("未应用", "Not applied")
          : t.state === "ask"
            ? pick("等你确认", "Waiting for you")
            : "";
  const rows = Array.isArray(receipt?.rows) ? receipt.rows : [];
  return (
    <div className="tool" data-state={t.state}>
      <p>
        <Icon size={15} aria-hidden />
        <span>{toolName(t.name)}</span>
        {subject && !receipt && <span className="subject">{subject}</span>}
        {status && <b>{status}</b>}
      </p>
      {rows.length > 0 && (
        <ul aria-label={pick("更改结果", "Results")}>
          {rows.map((r, i) => {
            const name = (
              <>
                <KindIcon kind={r.kind} size={14} />
                <small>
                  {r.applied ? verb(r.action) : pick("未应用", "Not applied")}
                </small>
                <span>{r.title}</span>
              </>
            );
            // Trashed and daily rows have no page of their own to open.
            const opens =
              r.applied && r.id && r.action !== "delete" && r.kind !== "daily";
            return (
              <li key={i} data-off={!r.applied || undefined}>
                {opens ? (
                  <button type="button" onClick={() => record(r.kind, r.id!)}>
                    {name}
                  </button>
                ) : (
                  <div>{name}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
function Thought({ text, live }: { text: string; live: boolean }) {
  return (
    <details className="thought">
      <summary>
        <Sparkles size={15} aria-hidden />
        {live ? pick("正在思考", "Thinking") : pick("思考过程", "Reasoning")}
        <ChevronRight size={14} className="turn" aria-hidden />
      </summary>
      <p>{text}</p>
    </details>
  );
}
export function FileChips({
  files,
  remove,
}: {
  files: Attached[];
  remove?: (i: number) => void;
}) {
  if (!files.length) return null;
  return (
    <ul className="files chat-files">
      {files.map((f, i) => (
        <li key={i}>
          {remove ? (
            <button
              type="button"
              aria-label={pick("移除 ", "Remove ") + f.name}
              onClick={() => remove(i)}
            >
              <Paperclip size={14} aria-hidden />
              <span>{f.name}</span>
              <small aria-hidden>×</small>
            </button>
          ) : (
            <div>
              <Paperclip size={14} aria-hidden />
              <span>{f.name}</span>
              {!!f.size && <small>{sizeText(f.size)}</small>}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
export default memo(function Turn({ m, live }: { m: Msg; live?: boolean }) {
  const { toast } = useApp();
  const record = useRecord();
  const [all, showAll] = useState(false);
  const words = said(m);
  if (m.role === "user")
    return (
      <div className="asked">
        {words}
        <FileChips files={attachedOf(m)} />
      </div>
    );
  const parts = partsOf(m);
  const cited = sources(m);
  return (
    <div className="answer">
      {m.text ? (
        <Markdown body={m.text} onRecord={record} />
      ) : (
        parts.map((p, i) =>
          p.type === "text" ? (
            typeof p.text === "string" &&
            p.text && <Markdown key={i} body={p.text} onRecord={record} />
          ) : p.type === "tool" ? (
            <ToolLine key={i} t={p as Tool} />
          ) : p.type === "reasoning" && p.text?.trim() ? (
            <Thought
              key={i}
              text={p.text}
              live={!!live && i === parts.length - 1}
            />
          ) : null,
        )
      )}
      {cited.length > 0 && (
        <p className="sources">
          <small>{pick("来源", "Sources")}</small>
          {(all ? cited : cited.slice(0, 4)).map(([url, title]) => (
            <a
              key={url}
              href={url}
              target="_blank"
              rel="noopener noreferrer nofollow"
            >
              {title}
            </a>
          ))}
          {!all && cited.length > 4 && (
            <button type="button" onClick={() => showAll(true)}>
              {pick(`另 ${cited.length - 4} 个`, `${cited.length - 4} more`)}
            </button>
          )}
        </p>
      )}
      {!live && !hasContent(m) && !m.error && !m.stopped && (
        <small>{pick("在桌面版查看", "Open in the desktop app")}</small>
      )}
      {!live && !!m.error && <p className="danger">{String(m.error)}</p>}
      {!live && (!!words || !!m.stopped) && (
        <div className="row">
          {words && (
            <button
              type="button"
              className="icon faint"
              aria-label={pick("复制", "Copy")}
              onClick={() =>
                navigator.clipboard.writeText(words).then(
                  () => toast(pick("已复制", "Copied")),
                  () => toast(pick("无法复制", "Couldn’t copy")),
                )
              }
            >
              <Copy size={15} />
            </button>
          )}
          {!!m.stopped && <small>{pick("已停止", "Stopped")}</small>}
        </div>
      )}
    </div>
  );
});
