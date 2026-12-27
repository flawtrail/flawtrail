/** The same day so many months later, or the last one of a month that is shorter. The time of day stays. */
export function monthsAfter(from: Date, months: number): Date {
  const d = new Date(from);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const days = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(from.getUTCDate(), days));
  return d;
}
