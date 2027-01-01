import {
  AudioLines,
  CalendarDays,
  Columns3,
  Ellipsis,
  HandCoins,
  PenLine,
  Presentation,
  RefreshCw,
  Search as Glass,
  Settings as Gear,
  Sparkles,
  Sun,
  Trash2,
  TriangleAlert,
  CloudOff,
  type LucideIcon,
} from "lucide-react";
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  AppContext,
  useApp,
  useVersion,
  type App as Context,
  type Overlay,
} from "./app";
import { Away, Locked, Logo, Pair } from "./Gate";
import { pick } from "./i18n";
import { readLock } from "./lock";
import { localDay } from "./model";
import { currentPage, go, useRoute, type Page } from "./nav";
import { applyPrefs, onNight, readPrefs, savePrefs, type Prefs } from "./prefs";
import { lock, recheck, useSession, type State } from "./session";
import { Marker, Sheet } from "./ui";
import { applyUpdate, useUpdate } from "./update";
import { late } from "./late";
import Today from "./pages/Today";

const schedule = () => import("./pages/Schedule");
const loans = () => import("./pages/Loans");
const Kanban = late(
  () => import("./pages/Kanban"),
  (m) => m.default,
);
const Notes = late(
  () => import("./pages/Notes"),
  (m) => m.default,
);
const Calendar = late(schedule, (m) => m.default);
const EventSheet = late(schedule, (m) => m.EventSheet);
const Loans = late(loans, (m) => m.default);
const LoanSheet = late(loans, (m) => m.LoanSheet);
const TaskSheet = late(
  () => import("./pages/TaskSheet"),
  (m) => m.default,
);
const Meetings = late(
  () => import("./pages/Meetings"),
  (m) => m.default,
);
const Boards = late(
  () => import("./pages/Boards"),
  (m) => m.default,
);
const ChatPage = late(
  () => import("./pages/Chat"),
  (m) => m.default,
);
const Trash = late(
  () => import("./pages/Trash"),
  (m) => m.default,
);
const Settings = late(
  () => import("./pages/Settings"),
  (m) => m.default,
);
const Search = late(
  () => import("./Search"),
  (m) => m.default,
);
const code: Partial<Record<Page, { load: () => void }>> = {
  kanban: Kanban,
  calendar: Calendar,
  meetings: Meetings,
  loans: Loans,
  notes: Notes,
  boards: Boards,
  ai: ChatPage,
  trash: Trash,
  settings: Settings,
};
// Fetched alongside the session check instead of after it.
code[currentPage()]?.load();
/** The other pages, so that opening one does not wait for the network. */
export function warm() {
  for (const page of Object.values(code)) page.load();
  for (const sheet of [TaskSheet, EventSheet, LoanSheet, Search]) sheet.load();
}

const places: Record<Page, [LucideIcon, string, string]> = {
  today: [Sun, "今日", "Today"],
  kanban: [Columns3, "看板", "Kanban"],
  calendar: [CalendarDays, "日历", "Calendar"],
  meetings: [AudioLines, "会议", "Meetings"],
  loans: [HandCoins, "还款", "Repayments"],
  notes: [PenLine, "随记", "Notes"],
  boards: [Presentation, "白板", "Whiteboard"],
  ai: [Sparkles, "AI", "AI"],
  trash: [Trash2, "回收站", "Trash"],
  settings: [Gear, "设置", "Settings"],
};
const main: Page[] = [
  "today",
  "kanban",
  "calendar",
  "meetings",
  "loans",
  "notes",
  "boards",
  "ai",
];
const thumb: Page[] = ["today", "kanban", "calendar", "notes"];

export default function App() {
  const { state, locked } = useSession();
  const [prefs, setPrefs] = useState(readPrefs);
  const [night, turn] = useState(0);
  useEffect(() => onNight(() => turn((n) => n + 1)), []);
  // Text is picked while rendering, so the language has to be set before it.
  useMemo(() => applyPrefs(prefs), [prefs, night]);
  if (locked && state.at !== "out") return <Locked ready={state.at === "in"} />;
  if (state.at === "boot")
    return (
      <div className="gate" aria-busy="true">
        <div className="brand">
          <Logo />
        </div>
      </div>
    );
  if (state.at === "away") return <Away />;
  if (state.at === "out") return <Pair left={state.left} />;
  return (
    <Workspace
      key={state.session.id}
      state={state}
      prefs={prefs}
      setPrefs={setPrefs}
    />
  );
}
function useOnline() {
  return useSyncExternalStore(
    (f) => {
      window.addEventListener("online", f);
      window.addEventListener("offline", f);
      return () => {
        window.removeEventListener("online", f);
        window.removeEventListener("offline", f);
      };
    },
    () => navigator.onLine,
  );
}

function Workspace({
  state,
  prefs,
  setPrefs,
}: {
  state: Extract<State, { at: "in" }>;
  prefs: Prefs;
  setPrefs: (p: Prefs) => void;
}) {
  const { engine, session } = state;
  const route = useRoute();
  const online = useOnline();
  const [now, tick] = useState(Date.now());
  const [overlay, setOverlay] = useState<Overlay>();
  const [note, setNote] = useState<{
    text: string;
    undo?: () => void;
    key: number;
  }>();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function minute() {
      clearTimeout(timer);
      const at = Date.now();
      tick(at);
      timer = setTimeout(minute, 60000 - (at % 60000));
    }
    minute();
    const poll = setInterval(
      () => document.visibilityState === "visible" && void engine.sync(),
      45000,
    );
    function wake() {
      if (document.visibilityState === "hidden")
        return void engine.flush().catch(() => {});
      minute();
      recheck();
      engine.wake();
    }
    const again = () => engine.wake();
    const save = () => void engine.flush().catch(() => {});
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", again);
    window.addEventListener("pagehide", save);
    return () => {
      clearTimeout(timer);
      clearInterval(poll);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", again);
      window.removeEventListener("pagehide", save);
    };
  }, [engine]);
  useIdle();
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(undefined), note.undo ? 6000 : 2600);
    return () => clearTimeout(timer);
  }, [note]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === "k"
      ) {
        e.preventDefault();
        if (!document.querySelector("dialog[open]"))
          setOverlay({ kind: "search" });
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  // A temporary device loses unsent edits with the page.
  useEffect(() => {
    if (!session.temporary) return;
    const warn = (e: BeforeUnloadEvent) => engine.waiting && e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [engine, session.temporary]);
  const toast = useCallback(
    (text: string, undo?: () => void) =>
      setNote({ text, undo, key: Math.random() }),
    [],
  );
  const app: Context = {
    engine,
    session,
    edit: session.role !== "read",
    online,
    now,
    today: localDay(now),
    prefs,
    setPrefs: (p) => {
      if (!session.temporary) savePrefs(p);
      setPrefs(p);
    },
    open: setOverlay,
    toast,
  };
  const waiting = useFirstSync(engine);
  const close = () => setOverlay((o) => (o === overlay ? undefined : o));
  const { page, id } = route;
  return (
    <AppContext.Provider value={app}>
      <div className="app">
        <Rail page={page} />
        <main key={page} className="view">
          <Suspense fallback={<Loading />}>
            {/* An empty list here would claim there is nothing to do. */}
            {waiting && page !== "settings" && <Loading />}
            {!waiting && page === "today" && <Today />}
            {!waiting && page === "kanban" && <Kanban id={id} />}
            {!waiting && page === "calendar" && <Calendar id={id} />}
            {!waiting && page === "meetings" && <Meetings id={id} />}
            {!waiting && page === "loans" && <Loans />}
            {!waiting && page === "notes" && <Notes id={id} />}
            {!waiting && page === "boards" && <Boards id={id} />}
            {!waiting && page === "ai" && <ChatPage id={id} />}
            {!waiting && page === "trash" && <Trash />}
            {page === "settings" && <Settings id={id} />}
          </Suspense>
        </main>
        <Dock page={page} />
        <Suspense fallback={null}>
          {overlay?.kind === "task" && (
            <TaskSheet key={overlay.id} id={overlay.id} close={close} />
          )}
          {overlay?.kind === "event" && (
            <EventSheet
              key={overlay.id ?? "new"}
              id={overlay.id}
              day={overlay.day}
              close={close}
            />
          )}
          {overlay?.kind === "loan" && (
            <LoanSheet
              key={overlay.id ?? "new"}
              id={overlay.id}
              close={close}
            />
          )}
          {overlay?.kind === "search" && <Search close={close} />}
          {overlay?.kind === "more" && <More page={page} close={close} />}
        </Suspense>
        {note && (
          <Toast
            key={note.key}
            text={note.text}
            undo={note.undo}
            close={() => setNote(undefined)}
          />
        )}
        <UpdateBar />
      </div>
    </AppContext.Provider>
  );
}
/** True until the first answer on a device that has nothing stored yet. */
function useFirstSync(engine: Context["engine"]) {
  const pending = useSyncExternalStore(
    engine.subscribe,
    () =>
      !engine.status.at &&
      !engine.waiting &&
      ["idle", "syncing"].includes(engine.status.state),
  );
  // Once shown, a page stays: a later attempt must not take a form away.
  const [shown, show] = useState(!pending);
  useEffect(() => {
    if (!pending) show(true);
  }, [pending]);
  return pending && !shown;
}
function Loading() {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLong(true), 12000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div
      className="loading"
      role="status"
      aria-label={pick("正在加载", "Loading")}
    >
      <Logo words={false} />
      {long && (
        <button className="subtle" onClick={() => location.reload()}>
          <RefreshCw size={15} />
          {pick("重新加载", "Reload")}
        </button>
      )}
    </div>
  );
}
/** In the top layer, so it is never hidden behind an open sheet. */
function Toast({
  text,
  undo,
  close,
}: {
  text: string;
  undo?: () => void;
  close: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    ref.current!.showPopover?.();
  }, []);
  return (
    <div ref={ref} popover="manual" className="toast" role="status">
      {text}
      {undo && (
        <button
          onClick={() => {
            undo();
            close();
          }}
        >
          {pick("撤销", "Undo")}
        </button>
      )}
    </div>
  );
}
function UpdateBar() {
  const waiting = useUpdate();
  if (!waiting) return null;
  return (
    <button className="update" onClick={applyUpdate}>
      <RefreshCw size={15} />
      {pick("有新版本，点此更新", "Update ready")}
    </button>
  );
}
function useIdle() {
  useEffect(() => {
    let last = Date.now();
    const check = () => {
      const saved = readLock();
      if (saved && Date.now() - last > saved.minutes * 60000) lock();
    };
    const active = () => {
      // Waking up after a long sleep must not count as activity first.
      check();
      last = Date.now();
    };
    const timer = setInterval(check, 5000);
    const events = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    for (const e of events)
      window.addEventListener(e, active, { passive: true, capture: true });
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      for (const e of events)
        window.removeEventListener(e, active, { capture: true });
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
}

/** Silent while all is well; says so only when something needs attention. */
function SyncState() {
  const { engine } = useApp();
  useVersion();
  const { state } = engine.status;
  const clashes = engine.clashes.length;
  if (clashes || state === "error" || state === "full")
    return (
      <button
        className="sync-state danger"
        onClick={() => go("settings", "sync")}
      >
        <TriangleAlert size={16} />
        <span>
          {clashes
            ? pick(`${clashes} 项需要选择`, `${clashes} to choose`)
            : pick("同步未完成", "Sync problem")}
        </span>
      </button>
    );
  if (state === "offline")
    return (
      <button className="sync-state" onClick={() => go("settings", "sync")}>
        <CloudOff size={16} />
        <span>
          {pick("离线", "Offline")}
          {engine.waiting > 0 && " " + engine.waiting}
        </span>
      </button>
    );
  return null;
}
function Rail({ page }: { page: Page }) {
  const { open } = useApp();
  const item = (p: Page) => {
    const [Icon, zh, en] = places[p];
    return (
      <button
        key={p}
        aria-current={page === p ? "page" : undefined}
        title={pick(zh, en)}
        onClick={() => go(p)}
      >
        <Icon aria-hidden />
        <span>{pick(zh, en)}</span>
      </button>
    );
  };
  return (
    <header className="rail">
      <button className="brand" onClick={() => go("today")} aria-label="Nook">
        <Logo />
      </button>
      <button
        className="seek"
        aria-label={pick("搜索", "Search")}
        onClick={() => open({ kind: "search" })}
      >
        <Glass aria-hidden />
        <span>{pick("搜索", "Search")}</span>
        <kbd aria-hidden>
          {/Mac/.test(navigator.platform) ? "⌘K" : "Ctrl K"}
        </kbd>
      </button>
      <nav aria-label={pick("主导航", "Main")}>
        <Marker />
        {main.map(item)}
        <i className="push" />
        {item("trash")}
        {item("settings")}
      </nav>
      <SyncState />
    </header>
  );
}
function Dock({ page }: { page: Page }) {
  const { open } = useApp();
  return (
    <div className="dock">
      <SyncState />
      <nav aria-label={pick("主导航", "Main")}>
        <Marker />
        {thumb.map((p) => {
          const [Icon, zh, en] = places[p];
          return (
            <button
              key={p}
              aria-current={page === p ? "page" : undefined}
              onClick={() => go(p)}
            >
              <Icon size={21} aria-hidden />
              <span>{pick(zh, en)}</span>
            </button>
          );
        })}
        <button
          aria-current={thumb.includes(page) ? undefined : "page"}
          onClick={() => open({ kind: "more" })}
        >
          <Ellipsis size={21} aria-hidden />
          <span>
            {thumb.includes(page)
              ? pick("更多", "More")
              : pick(places[page][1], places[page][2])}
          </span>
        </button>
      </nav>
    </div>
  );
}
function More({ page, close }: { page: Page; close: () => void }) {
  const { open } = useApp();
  return (
    <Sheet title={pick("更多", "More")} onClose={close}>
      <div className="more-grid">
        <button onClick={() => open({ kind: "search" })}>
          <Glass size={23} />
          {pick("搜索", "Search")}
        </button>
        {(
          ["meetings", "loans", "boards", "ai", "trash", "settings"] as Page[]
        ).map((p) => {
          const [Icon, zh, en] = places[p];
          return (
            <button
              key={p}
              aria-current={p === page ? "page" : undefined}
              onClick={() => go(p)}
            >
              <Icon size={23} />
              {pick(zh, en)}
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}
