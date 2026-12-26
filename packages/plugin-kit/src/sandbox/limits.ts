// How much one run of a plugin may use. Reading a scan and writing an export
// get more, because people start them and wait for them.

export interface RunLimits {
  /** Milliseconds of plugin code, without the time it waits. */
  cpuMs: number;
  /** Milliseconds from start to end. */
  wallMs: number;
  memoryMb: number;
  /** Calls to Flawtrail, requests included. */
  calls: number;
  /** Characters the plugin may hand back. */
  resultChars: number;
}

const MB = 1024 * 1024;
const NORMAL: RunLimits = { cpuMs: 3_000, wallMs: 30_000, memoryMb: 64, calls: 200, resultChars: 2 * MB };
const BACKGROUND: RunLimits = { ...NORMAL, cpuMs: 10_000, wallMs: 120_000, memoryMb: 128, calls: 1_000 };
const FILES: RunLimits = { cpuMs: 60_000, wallMs: 120_000, memoryMb: 768, calls: 2_000, resultChars: 60 * MB };

export const RUN_LIMITS: Record<string, RunLimits> = {
  event: BACKGROUND,
  schedule: BACKGROUND,
  importer: FILES,
  exporter: FILES,
  action: NORMAL,
  panel: { ...NORMAL, wallMs: 15_000 },
  widget: { ...NORMAL, wallMs: 15_000 },
  call: NORMAL,
  // People wait for these before they deliver.
  check: { ...NORMAL, wallMs: 10_000 },
  hook: NORMAL,
  // A model reads the answer, and pays for every word of it.
  tool: { ...NORMAL, resultChars: 256 * 1024 },
  review: { ...NORMAL, wallMs: 15_000 },
};

/** Characters in the calls of one run that wait for an answer. */
export const MAX_ASKED_CHARS = 32 * MB;
export const MAX_LOG_LINES = 200;
export const MAX_LOG_CHARS = 2_000;
