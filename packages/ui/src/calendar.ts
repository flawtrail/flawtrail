import { $t } from "@flawtrail/i18n/say";

// Date-only values use UTC arithmetic. A calendar day always stays the same
// day when moving through daylight-saving transitions or across time zones.
export const iso = (d: Date) => d.toISOString().slice(0, 10);
export const date = (key: string) => new Date(key + "T00:00:00Z");
export function validDay(key: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || key.startsWith("0000")) return false;
  const d = date(key);
  return Number.isFinite(d.getTime()) && iso(d) === key;
}
export function addDays(key: string, days: number) {
  const d = date(key);
  d.setUTCDate(d.getUTCDate() + days);
  return iso(d);
}
export function addMonths(key: string, months: number) {
  const d = date(key);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months, 1);
  if (d.getUTCFullYear() < 1 || d.getUTCFullYear() > 9999) return key;
  const last = new Date(d);
  last.setUTCMonth(d.getUTCMonth() + 1, 0);
  d.setUTCDate(Math.min(day, last.getUTCDate()));
  return iso(d);
}
export function monthDays(key: string) {
  const first = key.slice(0, 7) + "-01";
  const offset = (date(first).getUTCDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) => addDays(first, i - offset));
}
export function quickRanges(today: string) {
  const first = today.slice(0, 7) + "-01";
  const yesterday = addDays(today, -1);
  return [
    { label: $t("ui.calendar.today"), start: today, end: today },
    { label: $t("ui.calendar.yesterday"), start: yesterday, end: yesterday },
    { label: $t("ui.calendar.lastDays", { count: 7 }), start: addDays(today, -6), end: today },
    { label: $t("ui.calendar.lastDays", { count: 30 }), start: addDays(today, -29), end: today },
    { label: $t("ui.calendar.thisMonth"), start: first, end: today },
    { label: $t("ui.calendar.lastMonth"), start: addMonths(first, -1), end: addDays(first, -1) },
  ];
}
