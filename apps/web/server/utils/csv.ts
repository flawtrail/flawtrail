import type { H3Event } from "h3";

/** One CSV cell: quoted when needed, and guarded against spreadsheet formula injection. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : String(v);
  // Text that a spreadsheet would run as a formula gets a leading quote.
  // Numbers stay numbers, negative ones included.
  if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  // BOM so Excel reads UTF-8 (æ, ø, å) correctly.
  return "﻿" + [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function sendCsv(event: H3Event, filename: string, csv: string) {
  setHeader(event, "content-type", "text/csv; charset=utf-8");
  setHeader(event, "content-disposition", `attachment; filename="${filename.replace(/[^\w.-]+/g, "-")}"`);
  setHeader(event, "cache-control", "no-store");
  return csv;
}
