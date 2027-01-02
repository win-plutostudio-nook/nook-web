import {
  ArrowLeft,
  ArrowUp,
  MessageSquarePlus,
  Paperclip,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import type { Plan } from "nook-ai-core/ai/operations";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { loadServerAI, runAI } from "../ai";
import { useApp, useVersion } from "../app";
import {
  chatsOf,
  message,
  newChat,
  said,
  saveChat,
  type Chat,
  type Msg,
} from "../chat";
import { fileLimit } from "../engine";
import { say } from "../errors";
import { sizeText } from "../Files";
import { pick } from "../i18n";
import { localDay, monthDay, time } from "../model";
import { go } from "../nav";
import { Grow, Quiet } from "../ui";
import Review, { type Decision } from "./Review";
import Turn, {
  attachedOf,
  FileChips,
  filesOf,
  hasContent,
  receipts,
  settled,
  wrote,
} from "./Turn";

// The files of questions not answered yet, for another try if they could not be
// saved with the chat.
const unsent = new Map<string, File[]>();

export default function ChatPage({ id }: { id?: string }) {
  const { engine, edit, now, toast } = useApp();
  const version = useVersion();
  const chats = useMemo(
    () => chatsOf(engine).filter((c) => !c.deleted),
    [engine, version],
  );
  const chat = chats.find((c) => c.id === id);
  // Kept by chat: a new one gets its own address after its first answer or failure.
  const [faults, setFaults] = useState<Record<string, string | undefined>>({});
  const failed = useCallback(
    (id: string, why?: string) => setFaults((all) => ({ ...all, [id]: why })),
    [],
  );
  function trash(c: Chat) {
    saveChat(engine, { ...c, deleted: Date.now() });
    toast(pick("已移至回收站", "Moved to trash"), () => {
      const { deleted: _, ...rest } = c;
      saveChat(engine, rest as Chat);
    });
    go("ai", undefined, true);
  }
  const talking = !!id;
  return (
    <div className={"page ai" + (talking ? " reading" : "")}>
      <div className="note-side">
        <header className="page-head">
          <h1>AI</h1>
          {edit && (
            <button
              className="primary round"
              aria-label={pick("新对话", "New chat")}
              onClick={() => go("ai", "new")}
            >
              <MessageSquarePlus size={18} />
            </button>
          )}
        </header>
        <ul className="note-list scroll">
          {chats.map((c) => (
            <li key={c.id}>
              <button
                aria-current={c.id === id || undefined}
                onClick={() => go("ai", c.id)}
              >
                <b>{c.title || pick("对话", "Chat")}</b>
                <time>
                  {localDay(c.updated) === localDay(now)
                    ? time(c.updated)
                    : monthDay(c.updated, now)}
                </time>
                <span>
                  {said(c.msgs.at(-1) ?? message("user", "")).slice(0, 120)}
                </span>
              </button>
            </li>
          ))}
          {!chats.length && (
            <Quiet icon={<Sparkles size={24} />}>
              {pick("还没有对话", "No chats yet")}
            </Quiet>
          )}
        </ul>
      </div>
      <div className="note-main panel">
        <Thread
          key={id === "new" || !chat ? "new" : chat.id}
          chat={chat}
          trash={trash}
          faults={faults}
          failed={failed}
        />
      </div>
    </div>
  );
}

/** Adds a message, or replaces an earlier state of the same one. */
const withAnswer = (msgs: Msg[], m: Msg) =>
  msgs.some((x) => x.id === m.id)
    ? msgs.map((x) => (x.id === m.id ? m : x))
    : [...msgs, m];

function Thread({
  chat: saved,
  trash,
  faults,
  failed,
}: {
  chat?: Chat;
  trash: (c: Chat) => void;
  faults: Record<string, string | undefined>;
  failed: (id: string, why?: string) => void;
}) {
  const { engine, edit, online, toast } = useApp();
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  // Held here until the first answer, so opening the page never replaces it.
  const [draft, setDraft] = useState<Chat>();
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState<Msg>();
  const [asking, setAsking] = useState<{
    plan: Plan;
    decide: (d: Decision) => void;
  }>();
  const [attachable, setAttachable] = useState(false);
  const stop = useRef<AbortController>(undefined);
  const scroller = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const pinned = useRef(true);
  const chat = saved ?? draft;
  const fault = chat && faults[chat.id];
  const count = chat?.msgs.length ?? 0;
  // Follows the answer, unless the reader has scrolled away from it.
  useLayoutEffect(() => {
    const el = scroller.current!;
    if (pinned.current && !asking) el.scrollTop = el.scrollHeight;
  }, [count, busy, fault, live, asking]);
  useEffect(() => () => stop.current?.abort(), []);
  useEffect(() => {
    if (!edit || !online) return;
    let on = true;
    loadServerAI().then(
      (ai) => on && setAttachable(!!ai.routes.chat),
      // An older server answers words only.
      () => on && setAttachable(false),
    );
    return () => void (on = false);
  }, [edit, online]);

  async function ask(base: Chat) {
    const abort = (stop.current = new AbortController());
    const { signal } = abort;
    const question = base.msgs.at(-1)!;
    let latest: Msg | undefined;
    let kept = 0;
    let frame = 0;
    // Another device may have added to it while this was being answered.
    const keep = (m: Msg) => {
      const now = chatsOf(engine).find((c) => c.id === base.id) ?? base;
      saveChat(engine, {
        ...now,
        updated: Date.now(),
        msgs: withAnswer(now.msgs, m),
      });
    };
    const finish = (ended: Msg | undefined, why?: string) => {
      const m = ended && settled(ended);
      const done = m && hasContent(m);
      if (done)
        keep(
          signal.aborted
            ? { ...m, stopped: true }
            : why
              ? { ...m, error: why }
              : m,
        );
      else if (why && !signal.aborted) failed(base.id, why);
      if (done && !why && !signal.aborted) unsent.delete(question.id);
    };
    failed(base.id);
    pinned.current = true;
    setLive(undefined);
    setBusy(true);
    try {
      const answer = await runAI(engine, base, {
        signal,
        // Once saved with the chat they are read from there.
        files: filesOf(question).length ? undefined : unsent.get(question.id),
        onUpdate(m) {
          if (signal.aborted) return;
          latest = { ...m, parts: [...m.parts] };
          // What was written stays on record even if this page goes away.
          const written = receipts(m);
          if (written > kept) {
            kept = written;
            keep({ ...settled(latest), stopped: true });
          }
          frame ||= requestAnimationFrame(() => {
            frame = 0;
            if (stop.current === abort) setLive(latest);
          });
        },
        confirm: (plan) =>
          new Promise<Decision>((resolve) => {
            const decide = (d: Decision) => {
              signal.removeEventListener("abort", none);
              if (stop.current === abort) setAsking(undefined);
              pinned.current = true;
              resolve(d);
            };
            const none = () => decide({ selected: [] });
            if (signal.aborted) return none();
            signal.addEventListener("abort", none);
            setAsking({ plan, decide });
          }),
      });
      finish(answer, answer.error && String(answer.error));
    } catch (e) {
      finish(latest, typeof e === "string" ? e : say(e));
    }
    cancelAnimationFrame(frame);
    if (stop.current === abort) {
      setLive(undefined);
      setAsking(undefined);
      setBusy(false);
      if (!saved && !signal.aborted) go("ai", base.id, true);
    }
  }
  function halt() {
    stop.current?.abort();
    setLive(undefined);
    setBusy(false);
    if (chat && !saved) go("ai", chat.id, true);
  }
  function send() {
    const value = text.trim();
    if ((!value && !files.length) || busy || !online) return;
    const base = chat ?? newChat(value || files[0].name);
    const question = message("user", value);
    if (files.length) {
      unsent.set(question.id, files);
      // Not the desktop's own field: that one promises the contents are saved.
      question.attached = files.map(({ name, type, size }) => ({
        name,
        type,
        size,
      }));
    }
    const next = {
      ...base,
      updated: Date.now(),
      msgs: [...base.msgs, question],
    };
    saveChat(engine, next);
    setDraft(next);
    setText("");
    setFiles([]);
    void ask(next);
  }
  function attach(list: Iterable<File>) {
    const good: File[] = [];
    for (const f of list)
      if (!f.size) toast(pick(`${f.name} 是空文件`, `${f.name} is empty`));
      else if (f.size > fileLimit)
        toast(
          pick(
            `${f.name} 超过 ${sizeText(fileLimit)}`,
            `${f.name} is over ${sizeText(fileLimit)}`,
          ),
        );
      else good.push(f);
    setFiles((now) => [...now, ...good]);
  }

  const last = chat?.msgs.at(-1);
  // An answer that broke off can be asked for again, unless it changed something.
  const broken =
    last?.role === "assistant" &&
    !!(last.error || last.stopped) &&
    !wrote(last);
  const question = broken ? chat?.msgs.at(-2) : last;
  const unanswered = !busy && question?.role === "user";
  const lost =
    unanswered &&
    !filesOf(question).length &&
    attachedOf(question).length > 0 &&
    !unsent.has(question.id);
  function again() {
    if (!chat) return;
    const next = broken ? { ...chat, msgs: chat.msgs.slice(0, -1) } : chat;
    if (broken) saveChat(engine, next);
    void ask(next);
  }
  const shown = chat?.msgs.filter((m) => !busy || m.id !== live?.id) ?? [];
  const tail = live?.parts.at(-1);
  const waiting =
    busy &&
    !asking &&
    !(tail?.type === "text" && tail.text) &&
    !(tail?.type === "reasoning" && tail.text);
  return (
    <>
      <header className="note-head">
        <button
          className="icon only-narrow"
          aria-label={pick("返回", "Back")}
          onClick={() => go("ai", undefined, true)}
        >
          <ArrowLeft size={20} />
        </button>
        <h2>{chat?.title || pick("新对话", "New chat")}</h2>
        {saved && edit && (
          <button
            className="icon"
            aria-label={pick("移至回收站", "Move to trash")}
            title={pick("移至回收站", "Move to trash")}
            onClick={() => trash(saved)}
          >
            <Trash2 size={18} />
          </button>
        )}
      </header>
      <div
        ref={scroller}
        className="scroll thread"
        aria-live="polite"
        // Read out once it is whole, not word by word.
        aria-busy={busy}
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
      >
        {!chat && (
          <Quiet icon={<Sparkles size={26} />}>
            {pick("问点什么", "Ask something")}
          </Quiet>
        )}
        {shown.map((m) => (
          <Turn key={m.id} m={m} />
        ))}
        {busy && live && <Turn key={live.id} m={live} live />}
        {asking && <Review plan={asking.plan} decide={asking.decide} />}
        {waiting && (
          <div
            className="thinking"
            role="status"
            aria-label={pick("正在回答", "Answering")}
          >
            <i />
            <i />
            <i />
          </div>
        )}
        {unanswered && chat && (
          <div className="fault">
            {fault && <span>{fault}</span>}
            {edit &&
              (lost ? (
                <small>
                  {pick(
                    "附件已不在，请重新添加后提问",
                    "The files are no longer here. Attach them and ask again.",
                  )}
                </small>
              ) : (
                <button className="subtle" disabled={!online} onClick={again}>
                  <RefreshCw size={15} />
                  {pick("重试", "Try again")}
                </button>
              ))}
          </div>
        )}
      </div>
      {edit && (
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
          onDragOver={(e) => attachable && e.preventDefault()}
          onDrop={(e) => {
            if (!attachable || !e.dataTransfer.files.length) return;
            e.preventDefault();
            attach(e.dataTransfer.files);
          }}
        >
          <FileChips
            files={files}
            remove={(i) => setFiles(files.filter((_, n) => n !== i))}
          />
          {attachable && (
            <>
              <button
                type="button"
                className="icon"
                aria-label={pick("添加附件", "Attach files")}
                title={pick("添加附件", "Attach files")}
                onClick={() => picker.current!.click()}
              >
                <Paperclip size={18} />
              </button>
              <input
                ref={picker}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  attach([...(e.target.files ?? [])]);
                  e.target.value = "";
                }}
              />
            </>
          )}
          <Grow
            aria-label={pick("消息", "Message")}
            placeholder={
              online
                ? pick("问点什么", "Ask something")
                : pick("联网后可以提问", "Connect to ask")
            }
            value={text}
            onChange={setText}
            onPaste={(e) => {
              if (!attachable || !e.clipboardData.files.length) return;
              e.preventDefault();
              attach(e.clipboardData.files);
            }}
            onKeyDown={(e) => {
              if (
                e.key !== "Enter" ||
                e.shiftKey ||
                e.nativeEvent.isComposing ||
                e.keyCode === 229
              )
                return;
              if (!matchMedia("(pointer: fine)").matches) return;
              e.preventDefault();
              send();
            }}
          />
          {busy ? (
            <button
              type="button"
              className="primary round"
              aria-label={pick("停止", "Stop")}
              onClick={halt}
            >
              <Square size={14} fill="currentColor" />
            </button>
          ) : (
            <button
              className="primary round"
              disabled={(!text.trim() && !files.length) || !online}
              aria-label={pick("发送", "Send")}
            >
              <ArrowUp size={18} />
            </button>
          )}
        </form>
      )}
    </>
  );
}
