import {
  ArrowLeft,
  ArrowUp,
  Copy,
  MessageSquarePlus,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { useApp, useVersion } from "../app";
import {
  chatsOf,
  context,
  message,
  newChat,
  said,
  saveChat,
  type Chat,
} from "../chat";
import { say } from "../errors";
import { pick } from "../i18n";
import Markdown from "../Markdown";
import { localDay, monthDay, time } from "../model";
import { go } from "../nav";
import { Grow, Quiet } from "../ui";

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
          failed={(id, why) => setFaults((all) => ({ ...all, [id]: why }))}
        />
      </div>
    </div>
  );
}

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
  // Held here until the first answer, so opening the page never replaces it.
  const [draft, setDraft] = useState<Chat>();
  const [busy, setBusy] = useState(false);
  const stop = useRef<AbortController>(undefined);
  const end = useRef<HTMLDivElement>(null);
  const chat = saved ?? draft;
  const fault = chat && faults[chat.id];
  const count = chat?.msgs.length ?? 0;
  useEffect(() => {
    // Some browsers return a promise here; an effect must not.
    void end.current?.scrollIntoView({ block: "end" });
  }, [count, busy, fault]);
  useEffect(() => () => stop.current?.abort(), []);
  async function ask(base: Chat) {
    const abort = (stop.current = new AbortController());
    failed(base.id);
    setBusy(true);
    try {
      const { text } = await api<{ text: string }>(
        "/chat",
        { messages: context(base.msgs) },
        { signal: abort.signal, timeout: 90000 },
      );
      // Another device may have added to it while this was being answered.
      const latest = chatsOf(engine).find((c) => c.id === base.id) ?? base;
      saveChat(engine, {
        ...latest,
        updated: Date.now(),
        msgs: [...latest.msgs, message("assistant", text)],
      });
    } catch (e) {
      if (!abort.signal.aborted) failed(base.id, say(e));
    }
    if (stop.current === abort) {
      setBusy(false);
      if (!saved && !abort.signal.aborted) go("ai", base.id, true);
    }
  }
  function send() {
    const value = text.trim();
    if (!value || busy) return;
    const base = chat ?? newChat(value);
    const next = {
      ...base,
      updated: Date.now(),
      msgs: [...base.msgs, message("user", value)],
    };
    saveChat(engine, next);
    setDraft(next);
    setText("");
    void ask(next);
  }
  const last = chat?.msgs.at(-1);
  const unanswered = !busy && last?.role === "user";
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
      <div className="scroll thread" aria-live="polite">
        {!chat && (
          <Quiet icon={<Sparkles size={26} />}>
            {pick("问点什么", "Ask something")}
          </Quiet>
        )}
        {chat?.msgs.map((m) => {
          const words = said(m);
          return m.role === "user" ? (
            <p key={m.id} className="asked">
              {words}
            </p>
          ) : (
            <div key={m.id} className="answer">
              {words ? (
                <Markdown body={words} />
              ) : (
                <small>
                  {m.error
                    ? String(m.error)
                    : pick("在桌面版查看", "Open in the desktop app")}
                </small>
              )}
              {words && (
                <button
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
            </div>
          );
        })}
        {busy && (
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
            {edit && (
              <button className="subtle" onClick={() => ask(chat)}>
                <RefreshCw size={15} />
                {pick("重试", "Try again")}
              </button>
            )}
          </div>
        )}
        <div ref={end} />
      </div>
      {edit && (
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <Grow
            aria-label={pick("消息", "Message")}
            placeholder={
              online
                ? pick("问点什么", "Ask something")
                : pick("联网后可以提问", "Connect to ask")
            }
            value={text}
            onChange={setText}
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
              onClick={() => {
                stop.current?.abort();
                setBusy(false);
                if (chat && !saved) go("ai", chat.id, true);
              }}
            >
              <Square size={14} fill="currentColor" />
            </button>
          ) : (
            <button
              className="primary round"
              disabled={!text.trim() || !online}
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
