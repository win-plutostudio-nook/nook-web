import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { X } from "lucide-react";
import { pick } from "./i18n";
import { push, settle, sheets } from "./nav";

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The highlighter: one stroke that slides to whatever is current. */
export function Marker() {
  const ref = useRef<HTMLSpanElement>(null);
  const last = useRef("");
  useLayoutEffect(() => {
    const el = ref.current!;
    const box = el.parentElement!;
    function place() {
      const on = box.querySelector<HTMLElement>(
        ":scope > :is([aria-current=page],[aria-selected=true],[aria-pressed=true])",
      );
      el.style.opacity = on ? "1" : "0";
      if (!on) return;
      const next = `translate(${on.offsetLeft}px,${on.offsetTop}px)`;
      if (last.current === next + on.offsetWidth) return;
      // The first placement is not a movement.
      if (!last.current) {
        el.style.transition = "none";
        requestAnimationFrame(() => (el.style.transition = ""));
      }
      last.current = next + on.offsetWidth;
      el.style.width = on.offsetWidth + "px";
      el.style.height = on.offsetHeight + "px";
      el.style.transform = next;
    }
    place();
    const watch = new ResizeObserver(place);
    watch.observe(box);
    for (const child of box.children) if (child !== el) watch.observe(child);
    return () => watch.disconnect();
  });
  return <span ref={ref} className="marker" aria-hidden />;
}

export function Tabs<T extends string>({
  label,
  value,
  options,
  onChange,
  className = "",
}: {
  label: string;
  value: T;
  options: { id: T; name: ReactNode }[];
  onChange: (v: T) => void;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current!;
    const on = el.querySelector<HTMLElement>("[aria-selected=true]");
    if (on && el.scrollWidth > el.clientWidth)
      el.scrollTo({
        left: on.offsetLeft - (el.clientWidth - on.offsetWidth) / 2,
        behavior: still() ? "auto" : "smooth",
      });
  }, [value]);
  return (
    <div
      ref={box}
      className={"tabs " + className}
      role="tablist"
      aria-label={label}
      onKeyDown={(e) => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
        if (!step) return;
        e.preventDefault();
        const i = options.findIndex((o) => o.id === value) + step;
        const next = options[(i + options.length) % options.length];
        onChange(next.id);
        box.current
          ?.querySelector<HTMLElement>(`[data-tab="${next.id}"]`)
          ?.focus();
      }}
    >
      <Marker />
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="tab"
          data-tab={o.id}
          aria-selected={o.id === value}
          tabIndex={o.id === value ? 0 : -1}
          onClick={() => onChange(o.id)}
        >
          {o.name}
        </button>
      ))}
    </div>
  );
}

/** A dialog on desktop, a bottom sheet on a phone. Back and a pull close it. */
export function Sheet({
  title,
  onClose,
  dirty,
  wide,
  children,
  foot,
}: {
  title: string;
  onClose: () => void;
  dirty?: boolean;
  wide?: boolean;
  children: ReactNode;
  foot?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [asking, ask] = useState(false);
  const state = useRef({ onClose, dirty, sure: false });
  state.current = { ...state.current, onClose, dirty };
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    const entry = {
      close() {
        el.dataset.leaving = "";
        setTimeout(() => state.current.onClose(), still() ? 0 : 170);
      },
      guard() {
        if (!state.current.dirty || state.current.sure) return false;
        ask(true);
        return true;
      },
    };
    sheets.push(entry);
    push();
    return () => {
      const i = sheets.indexOf(entry);
      if (i < 0) return;
      sheets.splice(i, 1);
      settle();
    };
  }, []);
  const close = () => history.back();
  const pull = useRef<number>(undefined);
  function drop(y: number) {
    if (pull.current === undefined) return;
    const far = y - pull.current;
    pull.current = undefined;
    const el = ref.current!;
    el.style.transition = "";
    el.style.transform = "";
    if (far > 90) close();
  }
  return (
    <dialog
      ref={ref}
      className={wide ? "wide" : undefined}
      aria-label={title}
      onCancel={(e) => {
        if (e.target !== ref.current) return;
        e.preventDefault();
        close();
      }}
      onPointerDown={(e) => {
        if (e.target === ref.current && e.button === 0) {
          const r = ref.current!.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            close();
        }
      }}
    >
      <header
        className="sheet-head"
        onPointerDown={(e) => {
          if (
            e.pointerType !== "touch" ||
            (e.target as Element).closest("button")
          )
            return;
          pull.current = e.clientY;
          e.currentTarget.setPointerCapture(e.pointerId);
          ref.current!.style.transition = "none";
        }}
        onPointerMove={(e) => {
          if (pull.current === undefined) return;
          const y = Math.max(0, e.clientY - pull.current);
          ref.current!.style.transform = `translateY(${y}px)`;
        }}
        onPointerUp={(e) => drop(e.clientY)}
        onPointerCancel={() => drop(-Infinity)}
      >
        <h2>{title}</h2>
        <button
          type="button"
          className="icon"
          aria-label={pick("关闭", "Close")}
          onClick={close}
        >
          <X size={18} />
        </button>
      </header>
      <div className="sheet-body">{children}</div>
      {asking ? (
        <footer className="sheet-foot asking">
          <strong>{pick("有未保存的更改", "Unsaved changes")}</strong>
          <button
            type="button"
            className="subtle danger"
            onClick={() => {
              state.current.sure = true;
              close();
            }}
          >
            {pick("放弃", "Discard")}
          </button>
          <button
            type="button"
            className="primary"
            autoFocus
            onClick={() => ask(false)}
          >
            {pick("继续编辑", "Keep editing")}
          </button>
        </footer>
      ) : (
        foot && <footer className="sheet-foot">{foot}</footer>
      )}
    </dialog>
  );
}
/** Leave the sheet a control sits in, after saving. */
export const useLeave = () => () => {
  const top = sheets.at(-1);
  if (top) top.guard = () => false;
  history.back();
};

/** Asks by changing its own words; a second press goes through. */
export function Sure({
  children,
  ask,
  onSure,
  className = "subtle danger",
  ...rest
}: {
  ask: string;
  onSure: () => void;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  const [armed, arm] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => arm(false), 3500);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <button
      type="button"
      {...rest}
      aria-label={armed ? ask : rest["aria-label"]}
      className={className + (armed ? " armed" : "")}
      onBlur={() => arm(false)}
      onClick={() => {
        if (armed) onSure();
        arm(!armed);
      }}
    >
      {armed ? ask : children}
    </button>
  );
}

export function Switch({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="line">
      <span>{label}</span>
      <input
        type="checkbox"
        role="switch"
        className="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}
export function Choice<T extends string | number>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <select
      className="field"
      aria-label={label}
      disabled={disabled}
      value={value}
      onChange={(e) =>
        onChange(options.find(([v]) => String(v) === e.target.value)![0])
      }
    >
      {options.map(([v, name]) => (
        <option key={v} value={v}>
          {name}
        </option>
      ))}
    </select>
  );
}
export function Tick({
  done,
  half,
  label,
  onClick,
  disabled,
  square,
}: {
  done: boolean;
  half?: boolean;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  square?: boolean;
}) {
  return (
    <button
      type="button"
      className={"tick" + (square ? " square" : "") + (half ? " half" : "")}
      role="checkbox"
      aria-checked={done}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <i>
        <svg viewBox="0 0 12 12" aria-hidden>
          <path d="M2.4 6.4 5 8.9 9.7 3.4" pathLength="1" />
        </svg>
      </i>
    </button>
  );
}
export function Quiet({
  icon,
  children,
}: {
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="quiet">
      {icon}
      {children}
    </div>
  );
}
/** A text box as tall as its words. */
export function Grow({
  value,
  onChange,
  min = 1,
  ...rest
}: {
  value: string;
  onChange: (v: string) => void;
  min?: number;
} & Omit<
  React.TextareaHTMLAttributes<HTMLTextAreaElement>,
  "value" | "onChange"
>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    if (CSS.supports("field-sizing", "content")) return;
    el.style.height = "auto";
    el.style.height = el.scrollHeight + "px";
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={min}
      {...rest}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
export const enter = (e: React.KeyboardEvent) =>
  e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229;
export function Countdown({ until }: { until: number }) {
  const [now, tick] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const s = Math.max(0, Math.ceil((until - now) / 1000));
  return (
    <time className="countdown">
      {Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}
    </time>
  );
}
