// The services Flawtrail consists of, as the status page names them. The web app
// checks the first group and the worker the second, once a minute.

export const SERVICES = {
  database: { label: "Database", description: "PostgreSQL answers.", by: "web" },
  storage: { label: "File storage", description: "Screenshots, logos and PDFs can be saved.", by: "web" },
  spelling: { label: "Spelling and grammar", description: "The LanguageTool server answers.", by: "web" },
  plugins: { label: "Plugin host", description: "Runs the code of plugins, closed off from everything else.", by: "web" },
  worker: { label: "Worker", description: "Renders PDFs, sends webhooks and email, starts plugins, makes backups and ends expired risk acceptances.", by: "worker" },
  browser: { label: "PDF browser", description: "The Chrome that lays out PDFs is available.", by: "worker" },
  backup: { label: "Backups", description: "Every night, an encrypted copy of everything.", by: "worker" },
  email: { label: "Email", description: "The mail server takes what is sent. Shown while email is on.", by: "worker" },
} as const;

export type ServiceKey = keyof typeof SERVICES;
export const SERVICE_KEYS = Object.keys(SERVICES) as ServiceKey[];

export const CHECK_EVERY_MS = 60_000;
/** Without a reading for this long, whoever takes them isn't running. */
export const CHECK_STALE_MS = 3 * CHECK_EVERY_MS;
export const STATUS_DAYS = 30;

/** up · down (the last check failed) · silent (nothing has checked lately) · off (never set up) */
export type ServiceState = "up" | "down" | "silent" | "off";

export function serviceState(last: { ok: boolean; at: Date } | null, now = Date.now()): ServiceState {
  if (!last) return "off";
  if (now - last.at.getTime() > CHECK_STALE_MS) return "silent";
  return last.ok ? "up" : "down";
}
