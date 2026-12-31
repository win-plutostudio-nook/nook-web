import { Fingerprint, LockKeyhole, WifiOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, away, type Session } from "./api";
import { say } from "./errors";
import { count, pick } from "./i18n";
import { pause } from "./late";
import { tryPin } from "./lock";
import { dismissed, loginPasskey, passkeys } from "./passkeys";
import {
  admitted,
  boot,
  discardLeft,
  hasInvite,
  signOut,
  takeInvite,
  unlock,
} from "./session";
import { Countdown, Sure, Switch } from "./ui";

export function Logo({ words = true }: { words?: boolean }) {
  return (
    <>
      <svg
        viewBox="0 0 36 36"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.9"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M3 29V15L15 3H30Q33 3 33 6V21L21 33H6Q3 33 3 29Z" />
        <path d="M21 33V24Q21 21 24 21H33" />
      </svg>
      {words && <span>Nook</span>}
    </>
  );
}
function guess() {
  const ua = navigator.userAgent;
  const machine = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Windows/.test(ua)
          ? "Windows"
          : /Mac/.test(ua)
            ? "Mac"
            : "Linux";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Firefox|FxiOS/.test(ua)
      ? "Firefox"
      : /Chrome|CriOS/.test(ua)
        ? "Chrome"
        : /Safari/.test(ua)
          ? "Safari"
          : pick("浏览器", "browser");
  return machine + " " + browser;
}

type Request = { id: string; secret: string; code: string; expires: number };
export function Pair({ left }: { left: number }) {
  const [name, setName] = useState(guess);
  const [temporary, setTemporary] = useState(false);
  const [invited] = useState(hasInvite);
  const [request, setRequest] = useState<Request>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function start(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const invite = takeInvite();
      setRequest(
        await api<Request>("/pair/start", {
          name: name.trim(),
          temporary,
          ...(invite ? { invite } : {}),
        }),
      );
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 403
          ? pick(
              "邀请已过期，可以继续普通配对",
              "The invitation has expired. You can still pair without it.",
            )
          : say(e),
      );
    }
    setBusy(false);
  }
  async function passkey() {
    setBusy(true);
    setError(undefined);
    try {
      await loginPasskey();
      await admitted();
    } catch (e) {
      if (!dismissed(e))
        setError(
          e instanceof TypeError
            ? pick("连不上 Nook", "Can’t reach Nook")
            : pick(
                "这个浏览器还没有可用的通行密钥，请先配对",
                "No passkey works in this browser yet. Pair it first.",
              ),
        );
      setBusy(false);
    }
  }
  if (request)
    return (
      <Waiting
        request={request}
        first={!invited && !temporary}
        invited={invited}
        done={(message) => {
          setRequest(undefined);
          setError(message);
        }}
      />
    );
  return (
    <main className="gate">
      <div className="brand">
        <Logo />
      </div>
      <form className="panel" onSubmit={start}>
        <h1>{pick("连接这台设备", "Connect this device")}</h1>
        {left > 0 && (
          <div className="left">
            <p>
              {pick(
                `这里有 ${left} 项更改尚未同步，重新连接后会继续`,
                `${count(left, "", "change")} here never synced. Connect again to send ${left === 1 ? "it" : "them"}.`,
              )}
            </p>
            <Sure
              ask={pick("确认放弃", "Discard for good")}
              onSure={discardLeft}
            >
              {pick("放弃", "Discard")}
            </Sure>
          </div>
        )}
        <label>
          {pick("设备名称", "Device name")}
          <input
            className="field"
            required
            maxLength={64}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <Switch
          label={
            <>
              {pick("临时使用", "Temporary")}
              <small>
                {pick(
                  "内容不离线保存，8 小时后退出",
                  "Your data isn’t stored offline. Signs out after 8 hours.",
                )}
              </small>
            </>
          }
          checked={temporary}
          onChange={setTemporary}
        />
        <button className="primary big" disabled={busy || !name.trim()}>
          {pick("获取配对码", "Get pairing code")}
        </button>
        {passkeys && (
          <button
            type="button"
            className="subtle big"
            disabled={busy}
            onClick={passkey}
          >
            <Fingerprint size={18} />
            {pick("用通行密钥登录", "Sign in with a passkey")}
          </button>
        )}
        {error && (
          <p className="danger" role="alert">
            {error}
          </p>
        )}
      </form>
    </main>
  );
}
function Waiting({
  request,
  invited,
  first,
  done,
}: {
  request: Request;
  invited: boolean;
  first: boolean;
  done: (message?: string) => void;
}) {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    async function claim() {
      if (Date.now() >= request.expires)
        return done(
          pick("配对码已过期，请重新获取", "The code expired. Get a new one."),
        );
      try {
        const res = await api<{ pending?: true } & Partial<Session>>(
          "/pair/claim",
          { id: request.id, secret: request.secret },
          { timeout: 10000 },
        );
        if (!live) return;
        setOffline(false);
        if (!res.pending) return void admitted();
      } catch (e) {
        if (!live) return;
        if (!away(e)) {
          if (e instanceof ApiError && e.status === 429) {
            timer = setTimeout(claim, 8000);
            return;
          }
          return done(
            pick(
              "配对没有通过，请重新获取配对码",
              "Pairing didn’t go through. Get a new code.",
            ),
          );
        }
        setOffline(true);
      }
      timer = setTimeout(claim, 2000);
    }
    timer = setTimeout(claim, 1200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [request]);
  return (
    <main className="gate">
      <div className="brand">
        <Logo />
      </div>
      <section className="panel" aria-live="polite">
        <h1>{pick("配对码", "Pairing code")}</h1>
        <p className="big-code" aria-label={request.code.split("").join(" ")}>
          <span>{request.code.slice(0, 4)}</span>
          <span>{request.code.slice(4)}</span>
        </p>
        <p>
          {invited
            ? pick(
                "在显示二维码的设备上填入这个码",
                "Enter it on the device that showed the QR code",
              )
            : pick(
                "在已连接的设备上打开「设置 › 设备」并填入",
                "Enter it in Settings, Devices, on a device that is already connected",
              )}
        </p>
        {first && (
          <details>
            <summary>
              {pick(
                "首台设备在服务器上批准",
                "First device? Approve it on the server",
              )}
            </summary>
            <code>
              docker exec nook-server node nook.mjs approve {request.code} admin
            </code>
          </details>
        )}
        <div className="row">
          {offline ? (
            <small className="danger">
              {pick("连不上 Nook，正在重试", "Can’t reach Nook. Trying again.")}
            </small>
          ) : (
            <Countdown until={request.expires} />
          )}
          <button className="subtle" onClick={() => done()}>
            {pick("取消", "Cancel")}
          </button>
        </div>
      </section>
    </main>
  );
}

export function Away() {
  useEffect(() => {
    let live = true;
    void (async () => {
      // One attempt at a time: on a slow line, starting over never finishes.
      for (let wait = 2000; live; wait = Math.min(30000, wait * 2)) {
        await pause(wait);
        if (live) await boot(true);
      }
    })();
    return () => void (live = false);
  }, []);
  return (
    <main className="gate">
      <div className="brand">
        <Logo />
      </div>
      <section className="panel">
        <WifiOff size={24} />
        <h1>{pick("连不上 Nook", "Can’t reach Nook")}</h1>
        <p>
          {pick(
            "检查网络或服务器后重试",
            "Check your connection or the server, then try again",
          )}
        </p>
        <button className="primary big" onClick={() => void boot()}>
          {pick("重试", "Try again")}
        </button>
      </section>
    </main>
  );
}

export function Locked({ ready }: { ready: boolean }) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [until, setUntil] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!until) return;
    const timer = setTimeout(
      () => setUntil(0),
      Math.max(0, until - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [until]);
  async function open(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const result = await tryPin(pin);
    setBusy(false);
    if (result === true) return unlock();
    setPin("");
    setUntil(result);
    setError(pick("PIN 不对", "Wrong PIN"));
    input.current?.focus();
  }
  async function passkey() {
    setBusy(true);
    try {
      await loginPasskey();
      unlock();
      await boot();
    } catch (e) {
      if (!dismissed(e)) setError(say(e));
    }
    setBusy(false);
  }
  return (
    <main className="gate">
      <div className="brand">
        <Logo />
      </div>
      <form className="panel" onSubmit={open}>
        <LockKeyhole size={24} />
        <h1>{pick("已锁定", "Locked")}</h1>
        <input
          ref={input}
          autoFocus
          key={error ? "again" + until : "first"}
          className={"field pin" + (error ? " shake" : "")}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          aria-label="PIN"
          placeholder="PIN"
          disabled={!!until}
          value={pin}
          onChange={(e) => {
            setPin(e.target.value);
          }}
        />
        <button className="primary big" disabled={busy || !pin || !!until}>
          {pick("打开", "Unlock")}
        </button>
        {passkeys && (
          <button
            type="button"
            className="subtle big"
            disabled={busy}
            onClick={passkey}
          >
            <Fingerprint size={18} />
            {pick("用通行密钥", "Use a passkey")}
          </button>
        )}
        {error && (
          <p className="danger" role="alert">
            {error} {until > 0 && <Countdown until={until} />}
          </p>
        )}
        {ready && (
          <Sure
            className="plain-link"
            ask={pick("退出并清除本机内容", "Sign out and clear this device")}
            onSure={() => signOut().catch((e) => setError(say(e)))}
          >
            {pick("忘记 PIN", "Forgot PIN")}
          </Sure>
        )}
      </form>
    </main>
  );
}
