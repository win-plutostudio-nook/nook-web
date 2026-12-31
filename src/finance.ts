import type { Installment, Loan } from "./model";
import { locale } from "./i18n";

export function parseAmount(text: string) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return undefined;
  const amount = Number(match[1] + (match[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(amount) ? amount : undefined;
}
export function money(amount: number, currency: string) {
  return new Intl.NumberFormat(locale(), {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
    minimumFractionDigits: 2,
  }).format(amount / 100);
}
export const outstanding = (row: Installment) =>
  Math.max(0, row.amount - (row.paid ?? 0));

export function totals(loans: Loan[], from?: string, to?: string) {
  const byCurrency = new Map<
    string,
    {
      currency: string;
      total: number;
      paid: number;
      remaining: number;
      estimated: number;
    }
  >();
  for (const loan of loans) {
    if (loan.deleted) continue;
    const { currency } = loan;
    for (const row of loan.installments) {
      if ((from && row.day < from) || (to && row.day > to)) continue;
      const sum = byCurrency.get(currency) ?? {
        currency,
        total: 0,
        paid: 0,
        remaining: 0,
        estimated: 0,
      };
      sum.total += row.amount;
      sum.paid += row.paid ?? 0;
      sum.remaining += outstanding(row);
      if (row.estimated) sum.estimated += outstanding(row);
      byCurrency.set(currency, sum);
    }
  }
  return [...byCurrency.values()].sort((a, b) =>
    a.currency.localeCompare(b.currency),
  );
}
