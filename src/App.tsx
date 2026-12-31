import {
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
  lazy,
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
import { go, useRoute, type Page } from "./nav";
import { applyPrefs, onNight, readPrefs, savePrefs, type Prefs } from "./prefs";
import { lock, recheck, useSession, type State } from "./session";
import { Marker, Sheet } from "./ui";
import { applyUpdate, useUpdate } from "./update";
import Kanban from "./pages/Kanban";
import Today from "./pages/Today";

const Notes = lazy(() => import("./pages/Notes"));
const Calendar = lazy(() => import("./pages/Schedule"));
const EventSheet = lazy(() =>
  import("./pages/Schedule").then((m) => ({ default: m.EventSheet })),
);
const Loans = lazy(() => import("./pages/Loans"));
const LoanSheet = lazy(() =>
  import("./pages/Loans").then((m) => ({ default: m.LoanSheet })),
);
const TaskSheet = lazy(() => import("./pages/TaskSheet"));
const Boards = lazy(() => import("./pages/Boards"));
const ChatPage = lazy(() => import("./pages/Chat"));
const Trash = lazy(() => import("./pages/Trash"));
const Settings = lazy(() => import("./pages/Settings"));
const Search = lazy(() => import("./Search"));

const places: Record<Page, [LucideIcon, string, string]> = {
  today: [Sun, "今日", "Today"],
  kanban: [Columns3, "看板", "Kanban"],
  calendar: [CalendarDays, "日历", "Calendar"],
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
  const close = () => setOverlay((o) => (o === overlay ? undefined : o));
  const { page, id } = route;
  return (
    <AppContext.Provider value={app}>
      <div className="app">
        <Rail page={page} />
        <main key={page} className="view">
          <Suspense fallback={null}>
            {page === "today" && <Today />}
            {page === "kanban" && <Kanban id={id} />}
            {page === "calendar" && <Calendar id={id} />}
            {page === "loans" && <Loans />}
            {page === "notes" && <Notes id={id} />}
            {page === "boards" && <Boards id={id} />}
            {page === "ai" && <ChatPage id={id} />}
            {page === "trash" && <Trash />}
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
        {(["loans", "boards", "ai", "trash", "settings"] as Page[]).map((p) => {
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
