// How things are said on the screen, in the panel and to agents.

export const DAY = 86_400_000;

export const SEVERITIES = { critical: "Critical", high: "High", medium: "Medium", low: "Low", info: "Info" } as const;
export type Severity = keyof typeof SEVERITIES;

/** Whole days between two moments, by the calendar in UTC. */
export const daysBetween = (from: string, now: string): number => Math.max(0, Math.floor(Date.parse(now.slice(0, 10)) / DAY) - Math.floor(Date.parse(from.slice(0, 10)) / DAY));
export const days = (n: number): string => (n === 1 ? "1 day" : `${n} days`);
export function ago(at: string, now: string): string {
  const n = daysBetween(at, now);
  return n === 0 ? "today" : n === 1 ? "yesterday" : `${n} days ago`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 24 Dec, and with the year when it is another one. */
export function date(at: string, now: string): string {
  const [year, month, day] = at.slice(0, 10).split("-").map(Number) as [number, number, number];
  return `${day} ${MONTHS[month - 1]}${at.slice(0, 4) === now.slice(0, 4) ? "" : ` ${year}`}`;
}

export interface Payment {
  amount: number;
  currency: string;
  /** "" when the platform doesn't say. */
  at: string;
}
export function money(amount: number, currency: string): string {
  const [whole, cents] = amount.toFixed(2).split(".") as [string, string];
  const digits = whole.replace(/\B(?=(\d{3})+$)/g, ",") + (cents === "00" ? "" : `.${cents}`);
  return currency === "USD" ? `$${digits}` : `${digits} ${currency}`;
}
/** One amount for each currency: "$2,650 and 300 EUR". */
export function sum(payments: Payment[]): string {
  const totals = new Map<string, number>();
  for (const p of payments) totals.set(p.currency, (totals.get(p.currency) ?? 0) + p.amount);
  return [...totals].filter(([, amount]) => amount > 0).map(([currency, amount]) => money(amount, currency)).join(" and ");
}

/** The start of a longer text, on one line and between quotation marks. */
export function quote(text: string, longest = 140): string {
  const plain = text.replace(/[*_`#>]+/g, "").replace(/\s+/g, " ").trim();
  return `“${plain.length > longest ? `${plain.slice(0, longest - 1).trimEnd()}…` : plain}”`;
}
