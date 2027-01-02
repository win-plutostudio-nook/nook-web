import {
  Copy,
  Download,
  Fingerprint,
  LogOut,
  QrCode,
  RefreshCw,
} from "lucide-react";
import {
  Suspense,
  useCallback,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { api, ApiError, type Config, type Device, type Role } from "../api";
import { useApp, useVersion } from "../app";
import type { Clash } from "../engine";
import { say } from "../errors";
import { count, pick, type Language } from "../i18n";
import { late } from "../late";
import { clearLock, readLock, setLock, setMinutes } from "../lock";
import { localDay, monthDay, time } from "../model";
import { go } from "../nav";
import { dismissed, passkeys, registerPasskey } from "../passkeys";
import type { Prefs } from "../prefs";
import { nameOf, typeOf } from "../rows";
import { lock, signOut } from "../session";
import {
  applyUpdate,
  checkForUpdate,
  useUpdateStatus,
  webVersion,
} from "../update";
import { Choice, Countdown, Quiet, Sure, Switch, Tabs } from "../ui";
import {
  DeviceAISettings,
  draftOf,
  invalid,
  payload,
  ServerAIEditor,
} from "./AISettings";
const Qr = late(
  () => import("../Qr"),
  (m) => m.default,
);

type Section = "device" | "sync" | "devices" | "ai" | "activity";
export const roleName = (r: Role) =>
  ({
    admin: pick("管理", "Admin"),
    write: pick("可编辑", "Can edit"),
    read: pick("只读", "View only"),
  })[r];

export default function Settings({ id }: { id?: string }) {
  const { session } = useApp();
  const admin = session.role === "admin" && !session.temporary;
  const options: { id: Section; name: string }[] = [
    { id: "device", name: pick("本机", "This device") },
    { id: "sync", name: pick("同步", "Sync") },
    ...(admin
      ? [
          { id: "devices" as const, name: pick("设备", "Devices") },
          { id: "ai" as const, name: pick("今日与 AI", "Today and AI") },
          { id: "activity" as const, name: pick("记录与备份", "Activity") },
        ]
      : []),
  ];
  const tab = options.find((o) => o.id === id)?.id ?? "device";
  return (
    <div className="page settings">
      <header className="page-head">
        <h1>{pick("设置", "Settings")}</h1>
      </header>
      <Tabs
        label={pick("设置分类", "Settings")}
        value={tab}
        onChange={(s) => go("settings", s, true)}
        options={options}
      />
      <div className="scroll settings-body" key={tab}>
        {tab === "device" && <ThisDevice />}
        {tab === "sync" && <Sync />}
        {tab === "devices" && <Devices />}
        {tab === "ai" && <AI />}
        {tab === "activity" && <Activity />}
      </div>
    </div>
  );
}
const Group = ({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) => (
  <section className="panel group-box">
    {title && <h2>{title}</h2>}
    {children}
  </section>
);
const stamp = (at: number, now: number) =>
  (localDay(at) === localDay(now) ? pick("今天", "Today") : monthDay(at, now)) +
  " " +
  time(at);

function ThisDevice() {
  const { session, prefs, setPrefs, now, engine, edit, toast } = useApp();
  useVersion();
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<Prefs>) => setPrefs({ ...prefs, ...p });
  const waiting = engine.waiting;
  async function leave() {
    setBusy(true);
    try {
      await signOut();
    } catch (e) {
      toast(say(e));
      setBusy(false);
    }
  }
  async function add() {
    setBusy(true);
    try {
      await registerPasskey();
      toast(pick("已添加通行密钥", "Passkey added"));
    } catch (e) {
      if (!dismissed(e)) toast(say(e));
    }
    setBusy(false);
  }
  return (
    <>
      <Group>
        <div className="line">
          <span>
            <b>{session.name}</b>
            <small>
              {roleName(session.role)}
              {session.temporary && ", " + pick("临时", "temporary")}
            </small>
          </span>
          <small>
            {pick("有效至 ", "Until ") + stamp(session.expires, now)}
          </small>
        </div>
      </Group>
      <Group title={pick("外观", "Appearance")}>
        <div className="line">
          <span>{pick("主题", "Theme")}</span>
          <Tabs
            className="small"
            label={pick("主题", "Theme")}
            value={prefs.theme}
            onChange={(theme) => set({ theme })}
            options={[
              { id: "system", name: pick("系统", "System") },
              { id: "light", name: pick("浅色", "Light") },
              { id: "dark", name: pick("深色", "Dark") },
            ]}
          />
        </div>
        <div className="line">
          <span>{pick("字体", "Font")}</span>
          <Tabs
            className="small"
            label={pick("字体", "Font")}
            value={prefs.font}
            onChange={(font) => set({ font })}
            options={[
              {
                id: "hand",
                name: (
                  <span data-font="hand">{pick("手写", "Handwritten")}</span>
                ),
              },
              {
                id: "system",
                name: <span data-font="system">{pick("系统", "System")}</span>,
              },
            ]}
          />
        </div>
        <div className="line">
          <span>{pick("语言", "Language")}</span>
          <Choice<Language>
            label={pick("语言", "Language")}
            value={prefs.language}
            options={[
              ["system", pick("跟随系统", "System")],
              ["zh", "中文"],
              ["en", "English"],
            ]}
            onChange={(language) => set({ language })}
          />
        </div>
      </Group>
      {edit && <DeviceAISettings />}
      {!session.temporary && (
        <Group title={pick("安全", "Security")}>
          <LockSetting />
          {passkeys && (
            <div className="line">
              <span>
                {pick("通行密钥", "Passkey")}
                <small>
                  {pick(
                    "下次用指纹、面容或设备密码登录",
                    "Sign in with your fingerprint, face or device PIN",
                  )}
                </small>
              </span>
              <button className="subtle" disabled={busy} onClick={add}>
                <Fingerprint size={17} />
                {pick("添加", "Add")}
              </button>
            </div>
          )}
        </Group>
      )}
      <Group>
        <div className="line">
          <span>
            {pick("退出登录", "Sign out")}
            {waiting > 0 && !busy && (
              <small className="danger">
                {pick(
                  `${waiting} 项更改尚未同步，退出后会丢失`,
                  `${count(waiting, "", "change")} not synced yet will be lost`,
                )}
              </small>
            )}
          </span>
          <Sure
            ask={
              waiting
                ? pick("仍要退出", "Sign out anyway")
                : pick("确认退出", "Confirm sign out")
            }
            disabled={busy}
            onSure={leave}
          >
            <LogOut size={16} />
            {pick("退出", "Sign out")}
          </Sure>
        </div>
      </Group>
      <About />
    </>
  );
}
function About() {
  const { state, version } = useUpdateStatus();
  const ready = state === "ready";
  const busy = state === "checking" || state === "applying";
  return (
    <section className="panel group-box about">
      <div className="line">
        <span>
          Nook Web v{webVersion}
          <small role="status" className={state === "error" ? "danger" : ""}>
            {state === "current"
              ? pick("已是最新版本", "Up to date")
              : state === "error"
                ? pick("检查失败", "Couldn’t check")
                : ""}
          </small>
        </span>
        <button
          className={ready ? "primary" : "subtle"}
          disabled={busy}
          onClick={() => void (ready ? applyUpdate() : checkForUpdate())}
        >
          {ready ? (
            <Download size={16} />
          ) : (
            <RefreshCw size={16} className={busy ? "spin" : ""} />
          )}
          {
            {
              idle: pick("检查更新", "Check for updates"),
              checking: pick("正在检查", "Checking"),
              current: pick("检查更新", "Check for updates"),
              ready: version
                ? pick(`更新至 v${version}`, `Update to v${version}`)
                : pick("立即更新", "Update now"),
              error: pick("重试", "Try again"),
              applying: pick("正在更新", "Updating"),
            }[state]
          }
        </button>
      </div>
    </section>
  );
}
function LockSetting() {
  const { toast } = useApp();
  const [saved, setSaved] = useState(readLock);
  const [setting, open] = useState(false);
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const minutes: [number, string][] = [1, 5, 15, 60].map((m) => [
    m,
    count(m, "分钟", "minute"),
  ]);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    await setLock(pin, saved?.minutes ?? 5);
    setBusy(false);
    setSaved(readLock());
    open(false);
    setPin("");
    setAgain("");
    toast(pick("已开启自动锁定", "Auto-lock is on"));
  }
  return (
    <>
      <Switch
        label={
          <>
            {pick("自动锁定", "Auto-lock")}
            <small>
              {pick(
                "闲置后隐藏内容，用 PIN 打开",
                "Hides everything when idle. Opens with a PIN.",
              )}
            </small>
          </>
        }
        checked={!!saved || setting}
        onChange={(on) => {
          if (on) return open(true);
          clearLock();
          setSaved(undefined);
          open(false);
        }}
      />
      {setting && (
        <form className="pin-form" onSubmit={save}>
          {/* Keeps password managers from filing the PIN under a site login. */}
          <input
            className="field"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            aria-label={pick("新 PIN", "New PIN")}
            placeholder={pick("至少 4 位", "4 or more digits")}
            value={pin}
            onChange={(e) => setPin(e.target.value)}
          />
          <input
            className="field"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            aria-label={pick("再输一次", "Repeat PIN")}
            placeholder={pick("再输一次", "Repeat")}
            aria-invalid={
              (again.length >= pin.length && again !== pin) || undefined
            }
            value={again}
            onChange={(e) => setAgain(e.target.value)}
          />
          <button
            className="primary"
            disabled={busy || pin.length < 4 || pin !== again}
          >
            {pick("开启", "Turn on")}
          </button>
        </form>
      )}
      {saved && (
        <div className="line">
          <Choice
            label={pick("闲置时间", "Idle time")}
            value={saved.minutes}
            options={minutes}
            onChange={(m) => {
              setMinutes(m);
              setSaved(readLock());
            }}
          />
          <button className="subtle" onClick={lock}>
            {pick("立即锁定", "Lock now")}
          </button>
        </div>
      )}
    </>
  );
}

function Sync() {
  const { engine, now, session, edit } = useApp();
  useVersion();
  const { state, at, error } = engine.status;
  const waiting = engine.waiting;
  const clashes = engine.clashes;
  const label = {
    idle: pick("已同步", "Up to date"),
    syncing: pick("正在同步", "Syncing"),
    offline: pick("离线", "Offline"),
    error: pick("同步未完成", "Sync didn’t finish"),
    full: pick("无法写入本机存储", "Can’t save on this device"),
  }[state];
  return (
    <>
      <Group>
        <div className="line">
          <span>
            <b>{label}</b>
            <small>
              {state === "full"
                ? pick("清理空间后重试", "Free up some space, then try again")
                : state === "error"
                  ? error
                  : waiting
                    ? pick(
                        `${waiting} 项待上传`,
                        count(waiting, "", "change") + " to send",
                      )
                    : at
                      ? stamp(at, now)
                      : ""}
            </small>
          </span>
          <button
            className="subtle"
            disabled={state === "syncing"}
            onClick={() => void engine.sync()}
          >
            <RefreshCw
              size={16}
              className={state === "syncing" ? "spin" : ""}
            />
            {pick("同步", "Sync now")}
          </button>
        </div>
        {edit && (
          <Switch
            label={
              <>
                {pick("同步 AI 对话", "Sync AI chats")}
                <small>
                  {pick(
                    "关闭时对话只留在本机",
                    "When off, chats stay on this device",
                  )}
                </small>
              </>
            }
            checked={!!engine.setting("chats")}
            onChange={(on) => engine.syncChats(on)}
          />
        )}
        {session.temporary && (
          <small className="aside">
            {pick(
              "临时设备不离线保存内容",
              "Your data isn’t stored offline on a temporary device.",
            )}
          </small>
        )}
      </Group>
      {clashes.length > 0 && (
        <Group title={pick("两边都改过", "Changed in two places")}>
          {clashes.map((c) => (
            <ClashRow key={c.kind + c.id} c={c} />
          ))}
        </Group>
      )}
    </>
  );
}
/** What a version says, short enough to compare. */
function gist(c: Clash, side: "mine" | "theirs"): string {
  const v = side === "mine" ? c.value : c.clash.value;
  const other = side === "mine" ? c.clash.value : c.value;
  if (!v) return pick("已删除", "Deleted");
  if (!other) return nameOf(c.kind, v);
  const text = (x: unknown): string =>
    x === undefined || x === null
      ? pick("无", "none")
      : typeof x === "number" && x > 1e11
        ? stamp(x, Date.now())
        : typeof x === "string"
          ? x
          : JSON.stringify(x);
  const fields: Record<string, string> = {
    title: pick("标题", "Title"),
    name: pick("名称", "Name"),
    body: pick("内容", "Text"),
    stage: pick("状态", "Status"),
    due: pick("截止", "Due"),
    day: pick("日期", "Date"),
    time: pick("时间", "Time"),
    area: pick("区域", "Area"),
    deleted: pick("删除", "Deleted"),
    done: pick("完成", "Done"),
    priority: pick("优先级", "Priority"),
    installments: pick("分期", "Installments"),
    scene: pick("画面", "Drawing"),
  };
  const out = Object.keys(fields)
    .filter((k) => JSON.stringify(v[k]) !== JSON.stringify(other[k]))
    .map((k) =>
      k === "scene" || k === "installments"
        ? pick(`${fields[k]}不同`, `${fields[k]} differs`)
        : `${fields[k]}: ${text(v[k])}`,
    );
  return out.join("\n") || nameOf(c.kind, v);
}
function ClashRow({ c }: { c: Clash }) {
  const { engine, toast } = useApp();
  const settle = (choice: "mine" | "theirs" | "both") => {
    engine.resolve(c, choice);
    toast(pick("已处理", "Resolved"));
  };
  return (
    <div className="clash">
      <p>
        <small className="kind">{typeOf(c.kind)}</small>{" "}
        {nameOf(c.kind, c.value ?? c.clash.value)}
      </p>
      <div className="versions">
        <button onClick={() => settle("mine")}>
          <b>{pick("保留本机", "Keep this device’s")}</b>
          <span>{gist(c, "mine")}</span>
        </button>
        <button onClick={() => settle("theirs")}>
          <b>{pick("保留另一台", "Keep the other")}</b>
          <span>{gist(c, "theirs")}</span>
        </button>
      </div>
      {c.value && c.clash.value && (
        <button className="subtle" onClick={() => settle("both")}>
          {pick("两份都留", "Keep both")}
        </button>
      )}
    </div>
  );
}

/** Loads now, and again every so often while it is on screen. */
function useLoad<T>(
  path: string,
  every = 0,
): [T | undefined, () => void, string?] {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const load = useCallback(
    () =>
      api<T>(path).then(
        (d) => {
          setData(d);
          setError(undefined);
        },
        (e) => setError(say(e)),
      ),
    [path],
  );
  useEffect(() => {
    void load();
    if (!every) return;
    const timer = setInterval(
      () => document.visibilityState === "visible" && void load(),
      every,
    );
    return () => clearInterval(timer);
  }, [load, every]);
  return [data, () => void load(), error];
}
function useAct() {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  return [
    busy,
    async (work: () => Promise<unknown>, done?: string) => {
      setBusy(true);
      try {
        await work();
        if (done) toast(done);
        return true;
      } catch (e) {
        toast(say(e));
        return false;
      } finally {
        setBusy(false);
      }
    },
  ] as const;
}
type Request = {
  id: string;
  name: string;
  temporary: boolean;
  expires: number;
};
function Devices() {
  const { session, now, toast } = useApp();
  const [pending, reloadPending] = useLoad<{ requests: Request[] }>(
    "/admin/pending",
    4000,
  );
  const [list, reload, error] = useLoad<{ devices: Device[] }>(
    "/admin/devices",
    30000,
  );
  const [invite, setInvite] = useState<{ url: string; expires: number }>();
  const [busy, act] = useAct();
  useEffect(() => {
    if (!invite) return;
    const timer = setTimeout(
      () => setInvite(undefined),
      Math.max(0, invite.expires - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [invite]);
  // An approved device is listed once it collects its session, a moment later.
  const [approved, setApproved] = useState(0);
  useEffect(() => {
    if (!approved) return;
    const timers = [1000, 2500, 5000, 10000].map((wait) =>
      setTimeout(reload, wait),
    );
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [approved]);
  const waiting = pending?.requests ?? [];
  return (
    <>
      {waiting.length > 0 && (
        <Group title={pick("等待批准", "Waiting for approval")}>
          {waiting.map((r) => (
            <Approve
              key={r.id}
              r={r}
              done={() => {
                reloadPending();
                setApproved((n) => n + 1);
                setInvite(undefined);
              }}
            />
          ))}
        </Group>
      )}
      <Group title={pick("添加设备", "Add a device")}>
        {invite ? (
          <div className="invite">
            <Suspense fallback={<div className="qr" />}>
              <Qr
                text={invite.url}
                label={pick("邀请二维码", "Invitation QR code")}
              />
            </Suspense>
            <div>
              <p>
                {pick(
                  "用新设备扫描，再把它显示的配对码填到这里",
                  "Scan with the new device, then enter the code it shows here",
                )}
              </p>
              <Countdown until={invite.expires} />
              <button
                className="subtle"
                onClick={() =>
                  navigator.clipboard.writeText(invite.url).then(
                    () => toast(pick("已复制链接", "Link copied")),
                    () => toast(pick("无法复制", "Couldn’t copy")),
                  )
                }
              >
                <Copy size={15} />
                {pick("复制链接", "Copy link")}
              </button>
            </div>
          </div>
        ) : (
          <div className="line">
            <span>
              {pick(
                "用新设备扫码，或在上面直接打开本站",
                "Scan it with the new device, or open this site there",
              )}
            </span>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                act(async () => setInvite(await api("/pair/invite", {})))
              }
            >
              <QrCode size={17} />
              {pick("二维码", "Show QR")}
            </button>
          </div>
        )}
      </Group>
      <Group title={pick("已连接", "Connected")}>
        {error && !list && <Quiet>{error}</Quiet>}
        {list?.devices.map((d) => (
          <div key={d.id} className="line">
            <span>
              <b>
                {d.name}
                {d.id === session.id && (
                  <em className="chip">{pick("本机", "This device")}</em>
                )}
              </b>
              <small>
                {[
                  roleName(d.role),
                  d.temporary && pick("临时", "temporary"),
                  d.expires && d.expires < now
                    ? pick("已过期", "expired")
                    : d.lastSeen
                      ? pick("最近 ", "seen ") + stamp(d.lastSeen, now)
                      : "",
                ]
                  .filter(Boolean)
                  .join(pick("，", ", "))}
              </small>
            </span>
            {d.id !== session.id && (
              <Sure
                ask={pick("确认移除", "Remove now")}
                aria-label={pick("移除 ", "Remove ") + d.name}
                disabled={busy}
                onSure={() =>
                  act(
                    () => api("/admin/revoke", { id: d.id }),
                    pick("已移除", "Removed"),
                  ).then(reload)
                }
              >
                {pick("移除", "Remove")}
              </Sure>
            )}
          </div>
        ))}
      </Group>
    </>
  );
}
function Approve({ r, done }: { r: Request; done: () => void }) {
  const [code, setCode] = useState("");
  const [role, setRole] = useState<Role>("write");
  const [busy, act] = useAct();
  return (
    <form
      className="approve"
      onSubmit={async (e) => {
        e.preventDefault();
        if (
          await act(
            () => api("/admin/approve", { id: r.id, code: code.trim(), role }),
            pick("已批准 ", "Approved ") + r.name,
          )
        )
          done();
      }}
    >
      <div className="line">
        <span>
          <b>{r.name}</b>
          {r.temporary && <small>{pick("临时设备", "Temporary device")}</small>}
        </span>
        <Countdown until={r.expires} />
      </div>
      <div className="row wrap">
        <input
          className="field code"
          inputMode="numeric"
          autoComplete="off"
          maxLength={9}
          aria-label={pick("配对码", "Pairing code")}
          placeholder={pick("8 位配对码", "8-digit code")}
          value={code}
          onChange={(e) =>
            setCode(e.target.value.replace(/\D/g, "").slice(0, 8))
          }
        />
        <Choice<Role>
          label={pick("权限", "Access")}
          value={role}
          // A temporary device never administers anything.
          options={(r.temporary
            ? (["write", "read"] as Role[])
            : (["write", "read", "admin"] as Role[])
          ).map((x) => [x, roleName(x)])}
          onChange={setRole}
        />
        <button className="primary" disabled={busy || code.length !== 8}>
          {pick("批准", "Approve")}
        </button>
        <button
          type="button"
          className="subtle danger"
          disabled={busy}
          onClick={async () =>
            (await act(() => api("/admin/deny", { id: r.id }))) && done()
          }
        >
          {pick("拒绝", "Deny")}
        </button>
      </div>
    </form>
  );
}

const moduleNames: Record<string, [string, string]> = {
  daily: ["每日清单", "Daily lists"],
  tasks: ["任务", "Tasks"],
  schedule: ["日程", "Calendar"],
  loans: ["还款", "Repayments"],
  notes: ["随记", "Notes"],
  boards: ["白板名称", "Whiteboard names"],
  items: ["购物", "Shopping"],
};
function AI() {
  const [saved, , error] = useLoad<Config>("/admin/config");
  const [config, setConfig] = useState<Config>();
  const shown = config ?? saved;
  if (!shown) return error ? <Quiet>{error}</Quiet> : null;
  return (
    <AIForm key={JSON.stringify(shown)} saved={shown} update={setConfig} />
  );
}
/** Blank is null, the API’s own default; undefined is not a usable limit. */
function parseLimit(text: string) {
  const t = text.trim();
  const n = Number(t);
  if (!t) return null;
  return /^\d+$/.test(t) && n > 0 && Number.isSafeInteger(n) ? n : undefined;
}
function AIForm({
  saved,
  update,
}: {
  saved: Config;
  update: (c: Config) => void;
}) {
  const [f, set] = useState(saved);
  const [keys, setKeys] = useState({ todayKey: "", chatKey: "" });
  const typedLimits = {
    todayMaxTokens: String(saved.todayMaxTokens ?? ""),
    chatMaxTokens: String(saved.chatMaxTokens ?? ""),
  };
  const [limits, setLimits] = useState(typedLimits);
  // A server with several services has no use for the single ones below.
  const [ai, setAI] = useState(() => saved.ai && draftOf(saved.ai));
  const [stale, setStale] = useState(false);
  const { toast } = useApp();
  const [busy, act] = useAct();
  const patch = (p: Partial<Config>) => set({ ...f, ...p });
  const editable = [
    "todayEnabled",
    "time",
    "timezone",
    "language",
    "modules",
    "todayModel",
    "chatModel",
  ] as const;
  const changed: Record<string, unknown> = {};
  for (const k of editable)
    if (JSON.stringify(f[k]) !== JSON.stringify(saved[k])) changed[k] = f[k];
  for (const k of ["todayKey", "chatKey"] as const)
    if (keys[k]) changed[k] = keys[k].trim();
  let badLimit = false;
  for (const k of ["todayMaxTokens", "chatMaxTokens"] as const) {
    const n = parseLimit(limits[k]);
    if (n === undefined) badLimit = true;
    else if (saved[k] !== undefined && n !== saved[k]) changed[k] = n;
  }
  if (ai && saved.ai) {
    if (invalid(ai, saved.ai)) badLimit = true;
    const next = payload(ai);
    if (JSON.stringify(next) !== JSON.stringify(payload(draftOf(saved.ai))))
      changed.ai = next;
  }
  const zones =
    typeof Intl.supportedValuesOf === "function"
      ? Intl.supportedValuesOf("timeZone")
      : [];
  const mine = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const send = (body: object, done: string) =>
    act(async () => {
      try {
        update(await api<Config>("/admin/config", body));
      } catch (e) {
        if (!saved.ai || !(e instanceof ApiError) || e.status !== 409) throw e;
        // What was typed stays until the reader lets it go.
        setStale(true);
        return;
      }
      toast(done);
    });
  const limitLine = (k: keyof typeof limits, label: string) => {
    if (saved[k] === undefined) return null;
    const bad = parseLimit(limits[k]) === undefined;
    return (
      <div className="line">
        <span>
          {pick("输出上限", "Output limit")}
          <small role="status">
            {bad
              ? pick("请输入正整数", "Enter a whole number above 0")
              : pick("单位 token", "In tokens")}
          </small>
        </span>
        <input
          className="field"
          inputMode="numeric"
          autoComplete="off"
          aria-label={label}
          aria-invalid={bad || undefined}
          placeholder={pick("API 默认", "API default")}
          value={limits[k]}
          onChange={(e) => setLimits({ ...limits, [k]: e.target.value })}
        />
      </div>
    );
  };
  const keyLine = (k: "todayKey" | "chatKey", isSet: boolean) => (
    <div className="line key">
      <label>
        {pick("密钥", "API key")}
        <input
          className="field"
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={
            isSet
              ? pick("已设置，输入以更换", "Set. Type to replace.")
              : pick("未设置", "Not set")
          }
          value={keys[k]}
          onChange={(e) => setKeys({ ...keys, [k]: e.target.value })}
        />
      </label>
      {isSet && (
        <Sure
          ask={pick("确认清除", "Clear key")}
          disabled={busy}
          onSure={() => send({ [k]: "" }, pick("已清除密钥", "Key cleared"))}
        >
          {pick("清除", "Clear")}
        </Sure>
      )}
    </div>
  );
  return (
    <form
      className="ai-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (badLimit) return;
        void send(changed, pick("已保存", "Saved"));
      }}
    >
      <Group title={pick("今日简报", "Daily brief")}>
        <Switch
          label={pick("每天自动生成", "Write one every day")}
          checked={f.todayEnabled}
          onChange={(todayEnabled) => patch({ todayEnabled })}
        />
        <div className="line">
          <span>{pick("时间", "Time")}</span>
          <input
            type="time"
            className="field"
            aria-label={pick("时间", "Time")}
            required
            value={f.time}
            onChange={(e) => patch({ time: e.target.value })}
          />
        </div>
        <div className="line">
          <span>{pick("时区", "Time zone")}</span>
          <select
            className="field"
            aria-label={pick("时区", "Time zone")}
            value={f.timezone}
            onChange={(e) => patch({ timezone: e.target.value })}
          >
            {[...new Set([f.timezone, mine, ...zones])].map((z) => (
              <option key={z}>{z}</option>
            ))}
          </select>
        </div>
        <div className="line">
          <span>{pick("语言", "Language")}</span>
          <Choice
            label={pick("简报语言", "Brief language")}
            value={f.language}
            options={[
              ["zh", "中文"],
              ["en", "English"],
            ]}
            onChange={(language) => patch({ language })}
          />
        </div>
        <fieldset className="modules">
          <legend>{pick("AI 可以读取", "The AI can read")}</legend>
          {Object.entries(moduleNames).map(([m, name]) => (
            <label key={m}>
              <input
                type="checkbox"
                checked={f.modules.includes(m)}
                onChange={(e) =>
                  patch({
                    modules: e.target.checked
                      ? [...f.modules, m]
                      : f.modules.filter((x) => x !== m),
                  })
                }
              />
              {pick(...name)}
            </label>
          ))}
        </fieldset>
        {!ai && (
          <>
            <div className="line">
              <span>{pick("模型", "Model")}</span>
              <input
                className="field"
                aria-label={pick("简报模型", "Brief model")}
                spellCheck={false}
                autoCapitalize="off"
                required
                value={f.todayModel}
                onChange={(e) => patch({ todayModel: e.target.value.trim() })}
              />
            </div>
            {limitLine(
              "todayMaxTokens",
              pick("简报输出上限", "Brief output limit"),
            )}
            {keyLine("todayKey", f.todayKeySet)}
          </>
        )}
      </Group>
      {ai && saved.ai ? (
        <ServerAIEditor d={ai} saved={saved.ai} set={setAI} />
      ) : (
        <>
          <Group title={pick("对话", "Chat")}>
            <div className="line">
              <span>{pick("模型", "Model")}</span>
              <input
                className="field"
                aria-label={pick("对话模型", "Chat model")}
                spellCheck={false}
                autoCapitalize="off"
                required
                value={f.chatModel}
                onChange={(e) => patch({ chatModel: e.target.value.trim() })}
              />
            </div>
            {limitLine(
              "chatMaxTokens",
              pick("对话输出上限", "Chat output limit"),
            )}
            {keyLine("chatKey", f.chatKeySet)}
          </Group>
          <Group>
            <div className="line">
              <span>
                {pick("服务地址", "Provider")}
                <small>{f.provider}</small>
              </span>
              <small>{pick("在服务器上修改", "Changed on the server")}</small>
            </div>
          </Group>
        </>
      )}
      {(Object.keys(changed).length > 0 || badLimit) && (
        <div className="save-bar panel">
          {stale && (
            <small role="alert">
              {pick("其他设备改过设置", "Changed on another device")}
            </small>
          )}
          <button
            type="button"
            className="subtle"
            onClick={() => {
              set(saved);
              setLimits(typedLimits);
              setKeys({ todayKey: "", chatKey: "" });
              setAI(saved.ai && draftOf(saved.ai));
            }}
          >
            {pick("还原", "Reset")}
          </button>
          {stale ? (
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  update(await api<Config>("/admin/config"));
                  setStale(false);
                })
              }
            >
              {pick("载入最新设置", "Load latest")}
            </button>
          ) : (
            <button className="primary" disabled={busy || badLimit}>
              {pick("保存", "Save")}
            </button>
          )}
        </div>
      )}
    </form>
  );
}

function Activity() {
  const { now } = useApp();
  const [log, reload, error] = useLoad<{
    events: { at: number; event: string; device: string }[];
  }>("/admin/audit");
  const [devices] = useLoad<{ devices: Device[] }>("/admin/devices");
  const [busy, act] = useAct();
  const names: Record<string, string> = {
    login: pick("登录", "Signed in"),
    logout: pick("退出", "Signed out"),
    "pair.request": pick("请求配对", "Asked to pair"),
    approve: pick("批准设备", "Approved a device"),
    deny: pick("拒绝配对", "Denied a device"),
    revoke: pick("移除设备", "Removed a device"),
    backup: pick("备份", "Backed up"),
    "passkey.register": pick("添加通行密钥", "Added a passkey"),
    "sync.push": pick("上传更改", "Sent changes"),
    "config.updated": pick("修改设置", "Changed settings"),
    "chat.request": pick("AI 提问", "Asked the AI"),
    "today.manual": pick("手动生成简报", "Refreshed the brief"),
    "today.scheduled": pick("自动生成简报", "Wrote the daily brief"),
    "today.failed": pick("简报生成失败", "Brief failed"),
  };
  const who = (id: string) =>
    devices?.devices.find((d) => d.id === id)?.name ??
    (/^[0-9a-f-]{36}$/.test(id) ? pick("已移除的设备", "Removed device") : id);
  return (
    <>
      <Group>
        <div className="line">
          <span>
            {pick("备份", "Backup")}
            <small>{pick("保存在服务器上", "Kept on the server")}</small>
          </span>
          <button
            className="primary"
            disabled={busy}
            onClick={() =>
              act(
                () => api("/admin/backup", {}, { timeout: 300000 }),
                pick("备份完成", "Backed up"),
              ).then(reload)
            }
          >
            {busy
              ? pick("正在备份", "Backing up")
              : pick("立即备份", "Back up now")}
          </button>
        </div>
      </Group>
      <Group title={pick("记录", "Activity")}>
        {error && !log && <Quiet>{error}</Quiet>}
        {log && !log.events.length && (
          <Quiet>{pick("还没有记录", "Nothing yet")}</Quiet>
        )}
        <ul className="log">
          {[...(log?.events ?? [])]
            .sort((a, b) => b.at - a.at)
            .slice(0, 200)
            .map((e, i) => (
              <li key={i}>
                <time>{stamp(e.at, now)}</time>
                <span>{names[e.event] ?? e.event}</span>
                <small>{who(e.device)}</small>
              </li>
            ))}
        </ul>
      </Group>
    </>
  );
}
