import {
  effortsOf,
  canSearch,
  fresh,
  kinds,
  presetOf,
  presets,
} from "nook-ai-core/ai/presets";
import type { ServerAI } from "nook-ai-core/server";
import { ChevronRight, KeyRound } from "lucide-react";
import { useEffect, useState } from "react";
import { getDeviceAI, loadServerAI, setDeviceAI } from "../ai";
import type { DeviceAI } from "../ai";
import { ApiError } from "../api";
import { useApp, useVersion } from "../app";
import { say } from "../errors";
import { pick } from "../i18n";
import { Choice, Sure, Switch, Tabs } from "../ui";

const moduleNames: Record<string, [string, string]> = {
  work: ["工作任务", "Work tasks"],
  life: ["生活任务", "Life tasks"],
  daily: ["每日清单", "Daily lists"],
  calendar: ["日程", "Calendar"],
  notes: ["随记", "Notes"],
  boards: ["白板", "Whiteboards"],
  repayments: ["还款", "Repayments"],
  meetings: ["会议", "Meetings"],
};
function Modules({
  title,
  names,
  value,
  onChange,
}: {
  title: string;
  names: string[];
  value: string[];
  onChange: (modules: string[]) => void;
}) {
  return (
    <fieldset className="modules">
      <legend>{title}</legend>
      {names.map((m) => (
        <label key={m}>
          <input
            type="checkbox"
            checked={value.includes(m)}
            onChange={(e) =>
              onChange(
                e.target.checked ? [...value, m] : value.filter((x) => x !== m),
              )
            }
          />
          {moduleNames[m] ? pick(...moduleNames[m]) : m}
        </label>
      ))}
    </fieldset>
  );
}

/** What the AI may do from this device, within what the server allows. */
export function DeviceAISettings() {
  const { engine, online } = useApp();
  useVersion();
  const [server, setServer] = useState<ServerAI>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let on = true;
    loadServerAI().then(
      (ai) => {
        if (!on) return;
        setServer(ai);
        setError(undefined);
      },
      // A server from before this has no tools to set up.
      (e) =>
        on &&
        setError(
          e instanceof ApiError && e.status === 404 ? undefined : say(e),
        ),
    );
    return () => void (on = false);
  }, [online]);
  if (!server && !error) return null;
  const prefs = getDeviceAI(engine);
  const set = (p: Partial<DeviceAI>) => setDeviceAI(engine, { ...prefs, ...p });
  const names = Object.keys(moduleNames).filter((m) =>
    server?.modules.includes(m),
  );
  return (
    <section className="panel group-box">
      <h2>{pick("本机 AI", "AI on this device")}</h2>
      {server ? (
        <>
          <div className="line">
            <span>
              {pick("AI 更改内容时", "When the AI makes changes")}
              <small>
                {
                  {
                    confirm: pick("每次先由你确认", "You confirm every change"),
                    create: pick(
                      "新建直接保存，其他先确认",
                      "New items save right away. You confirm the rest.",
                    ),
                    direct: pick(
                      "全部直接保存，包括删除",
                      "Everything saves right away, deletions included",
                    ),
                  }[prefs.writeMode]
                }
              </small>
            </span>
            <Tabs
              className="small"
              label={pick("AI 更改内容时", "When the AI makes changes")}
              value={prefs.writeMode}
              onChange={(writeMode) => set({ writeMode })}
              options={[
                { id: "confirm", name: pick("先确认", "Ask") },
                { id: "create", name: pick("仅新建", "Create") },
                { id: "direct", name: pick("直接", "Direct") },
              ]}
            />
          </div>
          {names.length > 0 ? (
            <Modules
              title={pick("AI 可以使用", "The AI can use")}
              names={names}
              value={prefs.modules}
              onChange={(modules) => set({ modules })}
            />
          ) : (
            <small className="aside">
              {pick(
                "服务器没有开放任何内容",
                "The server shares nothing with the AI",
              )}
            </small>
          )}
        </>
      ) : (
        <small className="aside">{error}</small>
      )}
    </section>
  );
}

// —— the server's services, as an administrator edits them ——
type Saved = ServerAI["providers"][number];
type Feature = keyof ServerAI["routes"];
type Route = NonNullable<ServerAI["routes"][Feature]>;
/** Typed text stays as typed. key is only set when it is to change. */
export type Service = Saved & { key?: string; list: string; limit: string };
export type Draft = Omit<ServerAI, "providers"> & { providers: Service[] };
const edited = (p: Saved): Service => ({
  ...p,
  list: p.models.join("\n"),
  limit: p.maxTokens ? String(p.maxTokens) : "",
});
export const draftOf = (ai: ServerAI): Draft => ({
  ...ai,
  providers: ai.providers.map(edited),
});
const modelsIn = (list: string) => [
  ...new Set(
    list
      .split(/[\n,]/)
      .map((m) => m.trim())
      .filter(Boolean),
  ),
];
const goodLimit = (text: string) =>
  !text.trim() ||
  (/^\d+$/.test(text.trim()) &&
    Number(text) > 0 &&
    Number.isSafeInteger(Number(text)));
/** The whole configuration, as the server takes it. */
export const payload = (d: Draft) => ({
  revision: d.revision,
  routes: d.routes,
  modules: d.modules,
  providers: d.providers.map(({ keySet: _, key, list, limit, ...p }) => {
    const models = modelsIn(list);
    return {
      ...p,
      name: p.name.trim(),
      models,
      model: models.includes(p.model) ? p.model : (models[0] ?? ""),
      maxTokens: Number(limit) || 0,
      ...(key !== undefined && { key: key.trim() }),
    };
  }),
});
const has = (providers: { id: string; models: string[] }[], r: Route) =>
  !!providers.find((p) => p.id === r.provider)?.models.includes(r.model);
const current = (d: Draft) =>
  d.providers.map((p) => ({ id: p.id, models: modelsIn(p.list) }));
/** A route whose model these edits took away. One that came so is left alone. */
const broken = (d: Draft, saved: ServerAI, f: Feature) => {
  const r = d.routes[f];
  if (!r || has(current(d), r)) return false;
  const was = saved.routes[f];
  return !(
    was?.provider === r.provider &&
    was.model === r.model &&
    !has(saved.providers, was)
  );
};
const features: Feature[] = ["chat", "today", "translation", "minutes"];
export const invalid = (d: Draft, saved: ServerAI) =>
  d.providers.some((p) => !p.name.trim() || !goodLimit(p.limit)) ||
  features.some((f) => broken(d, saved, f));
const regionName = (r?: string) =>
  r === "china" ? pick("中国", "China") : pick("国际", "Global");

function ServiceCard({
  p,
  was,
  edit,
  drop,
}: {
  p: Service;
  /** As saved; a new one has none. */
  was?: Saved;
  edit: (x: Partial<Service>) => void;
  drop: () => void;
}) {
  const preset = presetOf(p);
  const regional = preset && preset.base.global !== preset.base.china;
  const stored = !!p.keySet && p.key !== "";
  // Keys are issued per region.
  const moved = !!was && (was.region ?? "global") !== (p.region ?? "global");
  const keyed = p.key?.trim() || stored;
  const name = p.name.trim() || pick("未命名", "Unnamed");
  return (
    <details className="service" open={!was}>
      <summary>
        <span>
          <b>{name}</b>
          <small>
            {[
              preset
                ? preset.name !== p.name && preset.name
                : pick("自定义", "Custom"),
              regional && regionName(p.region),
            ]
              .filter(Boolean)
              .join(" · ")}
          </small>
        </span>
        <small className={keyed ? "" : "danger"}>
          <KeyRound size={14} aria-hidden />{" "}
          {keyed ? pick("已设置", "Set") : pick("无密钥", "No key")}
        </small>
        <ChevronRight size={16} className="turn" aria-hidden />
      </summary>
      <div className="line">
        <span>{pick("名称", "Name")}</span>
        <input
          className="field"
          aria-label={pick("服务名称", "Provider name")}
          aria-invalid={!p.name.trim() || undefined}
          value={p.name}
          onChange={(e) => edit({ name: e.target.value })}
        />
      </div>
      {regional ? (
        <div className="line">
          <span>
            {pick("地区", "Region")}
            <small>
              {pick("更换后需要新密钥", "Switching needs a new key")}
            </small>
          </span>
          <Tabs
            className="small"
            label={pick("地区", "Region")}
            value={p.region ?? "global"}
            onChange={(region) =>
              region !== (p.region ?? "global") &&
              edit({
                region,
                base: preset.base[region],
                key:
                  p.keySet && region !== (was?.region ?? "global")
                    ? ""
                    : undefined,
              })
            }
            options={[
              { id: "global", name: regionName("global") },
              { id: "china", name: regionName("china") },
            ]}
          />
        </div>
      ) : (
        !preset && (
          <div className="line">
            <span>
              {pick("地址", "Address")}
              <small>{p.base}</small>
            </span>
            <small>{pick("在服务器上修改", "Changed on the server")}</small>
          </div>
        )
      )}
      <div className="line key">
        <label>
          {pick("密钥", "API key")}
          <input
            className="field"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={
              stored
                ? pick("已设置，输入以更换", "Set. Type to replace.")
                : p.keySet
                  ? pick("保存后清除", "Cleared when saved")
                  : pick("未设置", "Not set")
            }
            value={p.key ?? ""}
            onChange={(e) =>
              edit({
                key: e.target.value || (moved && p.keySet ? "" : undefined),
              })
            }
          />
        </label>
        {stored && !p.key && (
          <button
            type="button"
            className="subtle danger"
            onClick={() => edit({ key: "" })}
          >
            {pick("清除", "Clear")}
          </button>
        )}
      </div>
      <label className="stack">
        {pick("模型，每行一个", "Models, one per line")}
        <textarea
          className="field"
          rows={2}
          spellCheck={false}
          autoCapitalize="off"
          value={p.list}
          onChange={(e) => edit({ list: e.target.value })}
        />
      </label>
      <div className="line">
        <span>
          {pick("输出上限", "Output limit")}
          <small role="status">
            {goodLimit(p.limit)
              ? pick("单位 token", "In tokens")
              : pick("请输入正整数", "Enter a whole number above 0")}
          </small>
        </span>
        <input
          className="field"
          inputMode="numeric"
          autoComplete="off"
          aria-label={pick("输出上限", "Output limit")}
          aria-invalid={!goodLimit(p.limit) || undefined}
          placeholder={pick("API 默认", "API default")}
          value={p.limit}
          onChange={(e) => edit({ limit: e.target.value })}
        />
      </div>
      {canSearch(p) && (
        <Switch
          label={pick("对话可联网搜索", "Web search in chat")}
          checked={p.search}
          onChange={(search) => edit({ search })}
        />
      )}
      <label className="stack">
        {pick("附加说明", "Instructions")}
        <textarea
          className="field"
          rows={2}
          placeholder={pick("选填", "Optional")}
          value={p.system}
          onChange={(e) => edit({ system: e.target.value })}
        />
      </label>
      <div className="line">
        <span />
        <Sure ask={pick("确认移除", "Remove now")} onSure={drop}>
          {pick("移除服务", "Remove provider")}
        </Sure>
      </div>
    </details>
  );
}

const featureName = (f: Feature) =>
  ({
    chat: pick("对话", "Chat"),
    today: pick("今日简报", "Daily brief"),
    translation: pick("会议翻译", "Meeting translation"),
    minutes: pick("会议纪要", "Meeting minutes"),
  })[f];
const effortName = (e: string) =>
  ({
    "": pick("默认", "Default"),
    none: pick("不思考", "No thinking"),
    minimal: pick("极低", "Minimal"),
    low: pick("低", "Low"),
    medium: pick("中", "Medium"),
    high: pick("高", "High"),
    xhigh: pick("很高", "Very high"),
    max: pick("最高", "Max"),
  })[e] ?? e;
function RouteLine({
  f,
  d,
  bad,
  choose,
}: {
  f: Feature;
  d: Draft;
  bad: boolean;
  choose: (r?: Route) => void;
}) {
  const r = d.routes[f];
  const providers = d.providers.map((p) => ({ p, models: modelsIn(p.list) }));
  const owner = d.providers.find((p) => p.id === r?.provider);
  const listed = !!r && has(current(d), r);
  const efforts = owner ? effortsOf(owner) : [];
  const key = (provider: string, model: string) =>
    JSON.stringify([provider, model]);
  return (
    <div className="line route">
      <span>
        {featureName(f)}
        {bad && (
          <small className="danger" role="status">
            {pick("请另选模型", "Choose another model")}
          </small>
        )}
      </span>
      <select
        className="field"
        aria-label={featureName(f) + pick("模型", " model")}
        aria-invalid={bad || undefined}
        value={r ? key(r.provider, r.model) : ""}
        onChange={(e) => {
          if (!e.target.value) return choose();
          const [provider, model] = JSON.parse(e.target.value);
          const next = d.providers.find((p) => p.id === provider)!;
          choose({
            provider,
            model,
            effort: r && effortsOf(next).includes(r.effort) ? r.effort : "",
          });
        }}
      >
        <option value="">{pick("未设置", "Not set")}</option>
        {r && !listed && (
          <option value={key(r.provider, r.model)}>
            {r.model + pick("（不在列表中）", " (not listed)")}
          </option>
        )}
        {providers.map(({ p, models }) => (
          <optgroup key={p.id} label={p.name.trim() || "—"}>
            {models.map((m) => (
              <option key={m} value={key(p.id, m)}>
                {m}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {r && owner && (
        <Choice
          label={featureName(f) + pick("思考强度", " effort")}
          value={r.effort}
          options={[...new Set([...efforts, r.effort])].map((e) => [
            e,
            effortName(e),
          ])}
          onChange={(effort) => choose({ ...r, effort })}
        />
      )}
    </div>
  );
}

export function ServerAIEditor({
  d,
  saved,
  set,
}: {
  d: Draft;
  saved: ServerAI;
  set: (d: Draft) => void;
}) {
  const edit = (id: string, x: Partial<Service>) =>
    set({
      ...d,
      providers: d.providers.map((p) => (p.id === id ? { ...p, ...x } : p)),
    });
  return (
    <>
      <section className="panel group-box">
        <h2>{pick("AI 服务", "AI providers")}</h2>
        {d.providers.map((p) => (
          <ServiceCard
            key={p.id}
            p={p}
            was={saved.providers.find((x) => x.id === p.id)}
            edit={(x) => edit(p.id, x)}
            drop={() =>
              set({
                ...d,
                providers: d.providers.filter((x) => x.id !== p.id),
              })
            }
          />
        ))}
        <div className="line">
          <span>{pick("添加服务", "Add a provider")}</span>
          <select
            className="field"
            aria-label={pick("添加服务", "Add a provider")}
            value=""
            onChange={(e) => {
              const kind = kinds.find((k) => k === e.target.value);
              if (!kind) return;
              set({ ...d, providers: [...d.providers, edited(fresh(kind))] });
            }}
          >
            <option value="">{pick("选择", "Choose")}</option>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {presets[k].name}
              </option>
            ))}
          </select>
        </div>
      </section>
      <section className="panel group-box">
        <h2>{pick("用途与模型", "Models by use")}</h2>
        {features.map((f) => (
          <RouteLine
            key={f}
            f={f}
            d={d}
            bad={broken(d, saved, f)}
            choose={(r) => {
              const { [f]: _, ...routes } = d.routes;
              set({ ...d, routes: r ? { ...routes, [f]: r } : routes });
            }}
          />
        ))}
      </section>
      <section className="panel group-box">
        <h2>{pick("对话权限", "Chat access")}</h2>
        <Modules
          title={pick(
            "对话可以读取和更改，每台设备可再收窄",
            "Chat can read and change these. Each device can narrow it further.",
          )}
          names={Object.keys(moduleNames)}
          value={d.modules}
          onChange={(modules) => set({ ...d, modules })}
        />
      </section>
    </>
  );
}
