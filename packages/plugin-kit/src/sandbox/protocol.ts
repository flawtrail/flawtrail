import type { RunLimits } from "./limits.ts";

// What travels between Flawtrail, the plugin host and the thread a plugin runs
// in. One JSON object per line over HTTP; the same objects between threads.

/** One line of it. JSON leaves two characters as they are that a reader of lines takes for the end of one. */
export const toLine = (message: object): string => `${JSON.stringify(message).replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029")}\n`;

/** What `flawtrail` in the plugin is built from. Nothing secret. */
export interface RunContext {
  plugin: { id: string; version: string };
  settings: Record<string, unknown>;
  person: { id: string; name: string; agent: boolean; canPlan: boolean; canTriage: boolean; managesPlugins: boolean } | null;
  organisation: string;
  origin: string;
}

export interface RunRequest {
  code: string;
  /** event, action, panel … */
  kind: string;
  /** The handler: released_finding, createTicket … */
  name: string;
  /** JSON. */
  input: string;
  context: RunContext;
  limits: RunLimits;
}

export type LogLevel = "info" | "warn" | "error";

/** handler: the plugin's own mistake. limit: stopped by Flawtrail. missing: no such handler. host: the plugin host's problem. */
export type RunFailureKind = "handler" | "limit" | "missing" | "host";

export type FromPlugin =
  | { type: "call"; id: number; method: string; args: string }
  | { type: "log"; level: LogLevel; message: string }
  | { type: "done"; result: string; cpuMs: number }
  | { type: "failed"; kind: RunFailureKind; message: string; stack: string; cpuMs: number };

export type ToPlugin =
  | { type: "run"; run: RunRequest }
  /** `json`: { value } or { error: { message, code } }. */
  | { type: "answer"; id: number; json: string };
