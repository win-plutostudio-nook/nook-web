import { Check, HandCoins, Plus, Trash2, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useApp, useRows, useVersion } from "../app";
import { money, outstanding, parseAmount, totals } from "../finance";
import { pick } from "../i18n";
import { uid, type Installment, type Loan } from "../model";
import { shift } from "../planner";
import { live, setDeleted } from "../rows";
import { Choice, Grow, Quiet, Sheet, Switch, useLeave } from "../ui";
import {
  addDays,
  dayLabel,
  monthEnd,
  monthShift,
  monthStart,
  weekday,
  weekStart,
} from "../when";

const plain = (n: number) => (n / 100).toFixed(n % 100 ? 2 : 0);
function Amount({
  label,
  value,
  onChange,
  focus,
}: {
  label: string;
  value?: number;
  onChange: (v?: number) => void;
  focus?: boolean;
}) {
  const [text, setText] = useState<string>();
  const parse = (s: string) => parseAmount(s.replace(/[,，\s]/g, ""));
  return (
    <input
      className="field amount"
      inputMode="decimal"
      autoComplete="off"
      autoFocus={focus}
      placeholder="0.00"
      aria-label={label}
      aria-invalid={(!!text?.trim() && parse(text) === undefined) || undefined}
      value={text ?? (value === undefined ? "" : plain(value))}
      onFocus={(e) => e.target.select()}
      onBlur={() => setText(undefined)}
      onChange={(e) => {
        setText(e.target.value);
        const next = parse(e.target.value);
        if (next !== undefined) onChange(next);
        else if (!e.target.value.trim()) onChange(undefined);
      }}
    />
  );
}
const stateOf = (r: Installment, today: string) =>
  !outstanding(r)
    ? "paid"
    : r.day < today
      ? "late"
      : r.paid
        ? "part"
        : r.estimated
          ? "guess"
          : "open";
function Beads({ rows, today }: { rows: Installment[]; today: string }) {
  const merge = rows.length > 30;
  const runs: { state: string; count: number }[] = [];
  for (const r of [...rows].sort((a, b) => a.day.localeCompare(b.day))) {
    const state = stateOf(r, today);
    const last = runs.at(-1);
    if (merge && last?.state === state) last.count++;
    else runs.push({ state, count: 1 });
  }
  return (
    <span className={"beads" + (merge ? " merged" : "")} aria-hidden>
      {runs.map((x, i) => (
        <i
          key={i}
          data-state={x.state}
          style={merge ? { flexGrow: x.count } : undefined}
        />
      ))}
    </span>
  );
}
const nameOf = (l: Loan) => [l.platform, l.title].filter(Boolean).join(" · ");

export default function Loans() {
  const { today, now, open, edit } = useApp();
  const rows = useRows<Loan>("loans");
  const loans = useMemo(() => live(rows), [rows]);
  const [paying, pay] = useState<string>();
  const [all, setAll] = useState(false);
  const week = weekStart(today);
  const month = monthStart(today);
  const after = monthShift(month, 1);
  const ranges: [string, string | undefined, string | undefined][] = [
    [pick("已逾期", "Overdue"), undefined, addDays(today, -1)],
    [pick("本周", "This week"), week, addDays(week, 6)],
    [pick("本月", "This month"), month, monthEnd(today)],
    [pick("下月", "Next month"), after, monthEnd(after)],
    [pick("待还", "Outstanding"), undefined, undefined],
  ];
  const sums = ranges.map(
    ([, from, to]) =>
      new Map(totals(loans, from, to).map((x) => [x.currency, x])),
  );
  const currencies = [...sums[4].keys()];
  const due = loans
    .flatMap((loan) =>
      loan.installments
        .filter((r) => outstanding(r))
        .map((row) => ({ loan, row })),
    )
    .sort((a, b) => a.row.day.localeCompare(b.row.day));
  const soon = all ? due : due.filter((d) => d.row.day <= monthEnd(after));
  const bucket = (day: string) =>
    day < today
      ? pick("已逾期", "Overdue")
      : day <= addDays(week, 6)
        ? pick("本周", "This week")
        : day <= monthEnd(today)
          ? pick("本月", "This month")
          : day <= monthEnd(after)
            ? pick("下月", "Next month")
            : day.slice(0, 7).replace("-", "/");
  return (
    <div className="page loans">
      <header className="page-head">
        <h1>{pick("还款", "Repayments")}</h1>
        {edit && (
          <button
            className="primary round"
            aria-label={pick("新建还款计划", "New repayment plan")}
            onClick={() => open({ kind: "loan" })}
          >
            <Plus size={19} />
          </button>
        )}
      </header>
      {!loans.length ? (
        <Quiet icon={<HandCoins size={26} />}>
          {pick("还没有还款计划", "No repayment plans yet")}
          {edit && (
            <button className="primary" onClick={() => open({ kind: "loan" })}>
              {pick("新建计划", "New plan")}
            </button>
          )}
        </Quiet>
      ) : (
        <div className="scroll loan-body">
          <section className="panel ledger">
            {currencies.map((c) => (
              <div key={c} className="ledger-row">
                <b>{c}</b>
                {ranges.map(([name], i) => {
                  const s = sums[i].get(c);
                  const left = s?.remaining ?? 0;
                  return (
                    <div key={name} data-late={(!i && left > 0) || undefined}>
                      <small>{name}</small>
                      <strong>
                        {left ? (
                          (s!.estimated ? "≈ " : "") + money(left, c)
                        ) : (
                          <Check
                            size={16}
                            aria-label={pick("已还清", "Paid up")}
                          />
                        )}
                      </strong>
                    </div>
                  );
                })}
              </div>
            ))}
          </section>
          <section className="panel dues">
            {!due.length && (
              <Quiet icon={<Check size={24} />}>
                {pick("全部还清", "All paid up")}
              </Quiet>
            )}
            {soon.map(({ loan, row }, i) => {
              const name = bucket(row.day);
              return (
                <div key={row.id}>
                  {(!i || bucket(soon[i - 1].row.day) !== name) && (
                    <h2 className={row.day < today ? "danger" : ""}>{name}</h2>
                  )}
                  <div className="due">
                    <button
                      className="tick"
                      disabled={!edit}
                      aria-expanded={paying === row.id}
                      aria-label={pick("还款：", "Pay ") + nameOf(loan)}
                      onClick={() =>
                        pay(paying === row.id ? undefined : row.id)
                      }
                    >
                      <i data-state={stateOf(row, today)} />
                    </button>
                    <button
                      className="words"
                      onClick={() => open({ kind: "loan", id: loan.id })}
                    >
                      <span>{nameOf(loan)}</span>
                      <small>
                        {dayLabel(row.day, now)} {weekday(row.day)}
                      </small>
                    </button>
                    <strong>
                      {row.estimated && "≈ "}
                      {money(outstanding(row), loan.currency)}
                    </strong>
                  </div>
                  {paying === row.id && (
                    <Pay loan={loan} row={row} close={() => pay(undefined)} />
                  )}
                </div>
              );
            })}
            {due.length > soon.length && (
              <button className="subtle" onClick={() => setAll(true)}>
                {pick("更晚 ", "Later ")}
                {due.length - soon.length}
              </button>
            )}
          </section>
          <section className="panel plans">
            {[...loans]
              .sort(
                (a, b) =>
                  a.platform.localeCompare(b.platform) || a.created - b.created,
              )
              .map((l) => {
                const left = l.installments.filter((r) => outstanding(r));
                const sum = left.reduce((n, r) => n + outstanding(r), 0);
                return (
                  <button
                    key={l.id}
                    className="plan"
                    onClick={() => open({ kind: "loan", id: l.id })}
                  >
                    <span>{nameOf(l)}</span>
                    <strong>
                      {sum ? money(sum, l.currency) : <Check size={16} />}
                    </strong>
                    <Beads rows={l.installments} today={today} />
                    <small>
                      {left.length
                        ? pick(`余 ${left.length} 期`, `${left.length} left`)
                        : pick("已还清", "Paid off")}
                    </small>
                  </button>
                );
              })}
          </section>
        </div>
      )}
    </div>
  );
}
function Pay({
  loan,
  row,
  close,
}: {
  loan: Loan;
  row: Installment;
  close: () => void;
}) {
  const { engine, toast } = useApp();
  const rest = outstanding(row);
  const [amount, setAmount] = useState<number | undefined>(rest);
  const short = amount !== undefined && amount < rest;
  function pay(final: boolean) {
    if (!amount) return;
    const before = structuredClone(row);
    engine.change<Loan>("loans", loan.id, (l) => {
      const r = l.installments.find((x) => x.id === row.id);
      if (!r || outstanding(r) !== rest) return;
      r.paid = (r.paid ?? 0) + amount;
      r.paidAt = Date.now();
      // More than was due is simply the real amount.
      if ((final && r.estimated) || r.paid > r.amount) r.amount = r.paid;
      if (!outstanding(r)) delete r.estimated;
    });
    toast(pick("已记录还款", "Payment recorded"), () =>
      engine.change<Loan>("loans", loan.id, (l) => {
        l.installments = l.installments.map((x) =>
          x.id === row.id ? before : x,
        );
      }),
    );
    close();
  }
  return (
    <form
      className="pay"
      onSubmit={(e) => {
        e.preventDefault();
        pay(!!row.estimated);
      }}
    >
      <Amount
        focus
        label={pick("还款金额", "Payment amount")}
        value={amount}
        onChange={setAmount}
      />
      <button className="primary" disabled={!amount}>
        <Check size={16} />
        {short && !row.estimated
          ? pick("部分还款", "Pay part")
          : pick("已还", "Paid")}
      </button>
      {short && row.estimated && (
        <button
          type="button"
          className="subtle"
          disabled={!amount}
          onClick={() => pay(false)}
        >
          {pick("部分还款", "Pay part")}
        </button>
      )}
    </form>
  );
}

const currencies = [
  "CNY",
  "HKD",
  "TWD",
  "USD",
  "EUR",
  "GBP",
  "JPY",
  "KRW",
  "SGD",
  "AUD",
  "CAD",
  "MYR",
  "THB",
  "INR",
];
export function LoanSheet({ id, close }: { id?: string; close: () => void }) {
  const { engine, edit, today, toast } = useApp();
  useVersion();
  const row = id ? engine.get<Loan>("loans", id) : undefined;
  const [start] = useState<Loan>(
    () =>
      row ?? {
        id: uid(),
        created: Date.now(),
        platform: "",
        title: "",
        currency:
          engine.list<Loan>("loans").at(-1)?.currency ?? pick("CNY", "USD"),
        body: "",
        installments: [],
      },
  );
  const [f, set] = useState(start);
  const [make, setMake] = useState({
    day: today,
    amount: undefined as number | undefined,
    count: 12,
    estimated: false,
  });
  const leave = useLeave();
  if (id && (!row || row.deleted)) return null;
  const patch = (p: Partial<Loan>) => set({ ...f, ...p });
  const dirty = JSON.stringify(f) !== JSON.stringify(start);
  const valid =
    !!f.platform.trim() &&
    f.installments.length > 0 &&
    f.installments.every((r) => r.day);
  const change = (rid: string, p: Partial<Installment>) =>
    patch({
      installments: f.installments.map((r) =>
        r.id === rid ? { ...r, ...p } : r,
      ),
    });
  function generate() {
    if (!make.amount || !make.day) return;
    const fresh = Array.from({ length: make.count }, (_, i) => ({
      id: uid(),
      day: shift(make.day, { unit: "month", interval: 1 }, i),
      amount: make.amount!,
      ...(make.estimated ? { estimated: true } : {}),
    }));
    patch({
      installments: [...f.installments, ...fresh].sort((a, b) =>
        a.day.localeCompare(b.day),
      ),
    });
  }
  function save() {
    if (!valid) return;
    const next = {
      ...f,
      platform: f.platform.trim(),
      title: f.title.trim(),
      installments: f.installments.map((r) => ({
        ...r,
        amount: Math.max(r.amount, r.paid ?? 0),
      })),
    };
    // Only what was edited here; a payment recorded elsewhere meanwhile stays.
    if (row)
      engine.change<Loan>("loans", row.id, (l) => {
        for (const k of [
          "platform",
          "title",
          "currency",
          "body",
          "installments",
        ] as const)
          if (JSON.stringify(f[k]) !== JSON.stringify(start[k]))
            Object.assign(l, { [k]: next[k] });
      });
    else engine.put("loans", next);
    leave();
  }
  const sum = f.installments.reduce((n, r) => n + r.amount, 0);
  const paid = f.installments.reduce((n, r) => n + (r.paid ?? 0), 0);
  return (
    <Sheet
      title={
        row
          ? pick("还款计划", "Repayment plan")
          : pick("新建还款计划", "New repayment plan")
      }
      onClose={close}
      dirty={dirty}
      foot={
        edit && (
          <>
            {row && (
              <button
                className="subtle danger"
                onClick={() => {
                  setDeleted(engine, "loans", row.id);
                  toast(pick("已移至回收站", "Moved to trash"), () =>
                    setDeleted(engine, "loans", row.id, false),
                  );
                  leave();
                }}
              >
                <Trash2 size={16} />
                {pick("删除", "Delete")}
              </button>
            )}
            <span className="gap" />
            <button
              className="primary"
              disabled={!valid || !dirty}
              onClick={save}
            >
              {row ? pick("保存", "Save") : pick("创建", "Create")}
            </button>
          </>
        )
      }
    >
      <fieldset disabled={!edit} className="form">
        <input
          className="title"
          autoFocus={!row}
          aria-label={pick("平台", "Lender")}
          placeholder={pick("平台，如银行名称", "Lender, such as a bank")}
          value={f.platform}
          onChange={(e) => patch({ platform: e.target.value })}
        />
        <div className="row wrap">
          <input
            className="field grow"
            aria-label={pick("名称", "Name")}
            placeholder={pick("名称，如车贷", "Name, such as Car loan")}
            value={f.title}
            onChange={(e) => patch({ title: e.target.value })}
          />
          <Choice
            label={pick("币种", "Currency")}
            value={f.currency}
            options={[...new Set([f.currency, ...currencies])].map(
              (c): [string, string] => [c, c],
            )}
            onChange={(currency) => patch({ currency })}
          />
        </div>
        {f.installments.length > 0 && (
          <div className="installments">
            <h3>
              {pick(
                `${f.installments.length} 期`,
                `${f.installments.length} installments`,
              )}
              <span>
                {money(paid, f.currency)} / {money(sum, f.currency)}
              </span>
            </h3>
            <Beads rows={f.installments} today={today} />
            <ul>
              {f.installments.map((r) => (
                <li key={r.id} data-paid={!outstanding(r) || undefined}>
                  <input
                    type="date"
                    className="field"
                    aria-label={pick("还款日", "Due date")}
                    value={r.day}
                    onChange={(e) => change(r.id, { day: e.target.value })}
                  />
                  <Amount
                    label={pick("金额", "Amount")}
                    value={r.amount}
                    onChange={(v) =>
                      v !== undefined && change(r.id, { amount: v })
                    }
                  />
                  {r.paid ? (
                    <small title={money(r.paid, f.currency)}>
                      {outstanding(r) ? (
                        pick("已还 ", "Paid ") + plain(r.paid)
                      ) : (
                        <Check size={16} aria-label={pick("已还", "Paid")} />
                      )}
                    </small>
                  ) : (
                    edit && (
                      <button
                        type="button"
                        className="icon faint"
                        aria-label={pick("移除这期", "Remove installment")}
                        onClick={() =>
                          patch({
                            installments: f.installments.filter(
                              (x) => x.id !== r.id,
                            ),
                          })
                        }
                      >
                        <X size={15} />
                      </button>
                    )
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        {edit && (
          <div className="maker">
            <div className="row wrap">
              <label className="named">
                {pick("首期", "First")}
                <input
                  type="date"
                  className="field"
                  value={make.day}
                  onChange={(e) => setMake({ ...make, day: e.target.value })}
                />
              </label>
              <label className="named">
                {pick("每期", "Each")}
                <Amount
                  label={pick("每期金额", "Amount each")}
                  value={make.amount}
                  onChange={(amount) => setMake({ ...make, amount })}
                />
              </label>
              <label className="named">
                {pick("期数", "Months")}
                <input
                  type="number"
                  inputMode="numeric"
                  className="field short"
                  min={1}
                  max={480}
                  value={make.count}
                  onChange={(e) =>
                    setMake({
                      ...make,
                      count: Math.min(
                        480,
                        Math.max(1, Math.floor(+e.target.value) || 1),
                      ),
                    })
                  }
                />
              </label>
            </div>
            <Switch
              label={pick("金额为估计", "Amounts are estimates")}
              checked={make.estimated}
              onChange={(estimated) => setMake({ ...make, estimated })}
            />
            <button
              type="button"
              className="subtle"
              disabled={!make.amount || !make.day}
              onClick={generate}
            >
              <Plus size={16} />
              {pick("加入分期", "Add installments")}
            </button>
          </div>
        )}
        <div className="body-box">
          <Grow
            min={2}
            aria-label={pick("备注", "Description")}
            placeholder={pick("备注", "Description")}
            value={f.body}
            onChange={(body) => patch({ body })}
          />
        </div>
      </fieldset>
    </Sheet>
  );
}
