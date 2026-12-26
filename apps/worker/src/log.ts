import { traceId } from "@flawtrail/telemetry";

// One JSON line per event: easy to read in a terminal, easy to ship to a log store.
function write(level: "info" | "error", msg: string, data: Record<string, unknown> = {}) {
  // trace_id leads from this line to the trace, for those who use telemetry.
  const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...data, trace_id: traceId() });
  (level === "error" ? process.stderr : process.stdout).write(`${line}\n`);
}
export const log = {
  info: (msg: string, data?: Record<string, unknown>) => write("info", msg, data),
  error: (msg: string, data?: Record<string, unknown>) => write("error", msg, data),
};
