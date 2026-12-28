import { z } from "zod";
import type { PluginManifest, SettingDefinition } from "./manifest.ts";

// A plugin's settings: what people may type, and where its requests may go.

export type SettingValue = string | number | boolean | null;
export type SettingValues = Record<string, SettingValue>;

export const isSecret = (s: SettingDefinition): s is Extract<SettingDefinition, { type: "secret" | "secretUrl" }> => s.type === "secret" || s.type === "secretUrl";
/** Something people fill in that the plugin can read. */
const isPlain = (s: SettingDefinition): s is Exclude<SettingDefinition, { type: "secret" | "secretUrl" | "keys" }> => !isSecret(s) && s.type !== "keys";
/** The settings the plugin reads, and those only. */
export const plainSettings = (manifest: Pick<PluginManifest, "settings">) => manifest.settings.filter(isPlain);
/** The settings that hold keys. */
export const keySettings = (manifest: Pick<PluginManifest, "settings">) => manifest.settings.filter((s) => s.type === "keys");

export class SettingError extends Error {
  key: string;
  constructor(key: string, message: string) {
    super(message);
    this.name = "SettingError";
    this.key = key;
  }
}

function readUrl(s: { key: string; label: string }, raw: string): string {
  const url = URL.parse(raw);
  if (!url || !/^https?:$/.test(url.protocol)) throw new SettingError(s.key, `${s.label}: enter a full address that starts with https://.`);
  if (url.username || url.password) throw new SettingError(s.key, `${s.label}: leave user names and passwords out of the address.`);
  return raw.replace(/\/+$/, "");
}

function readValue(s: ReturnType<typeof plainSettings>[number], raw: unknown): SettingValue {
  if (s.type === "boolean") return z.boolean().safeParse(raw).data ?? s.default;
  if (s.type === "number") {
    if (raw === null || raw === "" || raw === undefined) return null;
    const n = Number(raw);
    if (!Number.isFinite(n)) throw new SettingError(s.key, `${s.label}: enter a number.`);
    if (s.min !== undefined && n < s.min) throw new SettingError(s.key, `${s.label}: at least ${s.min}.`);
    if (s.max !== undefined && n > s.max) throw new SettingError(s.key, `${s.label}: at most ${s.max}.`);
    return n;
  }
  if (raw !== null && raw !== undefined && typeof raw !== "string") throw new SettingError(s.key, `${s.label}: enter text.`);
  const text = (raw ?? "").trim();
  const max = s.type === "textarea" ? 5000 : 2000;
  if (text.length > max) throw new SettingError(s.key, `${s.label}: at most ${max} characters.`);
  if (s.type === "select") return s.options.some((o) => o.value === text) ? text : s.default;
  if (s.type === "url" && text) return readUrl(s, text);
  return text;
}

/** The values a plugin starts with. */
export function defaultSettings(manifest: Pick<PluginManifest, "settings">): SettingValues {
  return Object.fromEntries(plainSettings(manifest).map((s) => [s.key, ("default" in s ? s.default : undefined) ?? (s.type === "number" ? null : "")]));
}

/** What someone saved, on top of what was there. Unknown keys are dropped. */
export function readSettings(manifest: Pick<PluginManifest, "settings">, input: Record<string, unknown>, before: SettingValues = {}): SettingValues {
  const known = { ...defaultSettings(manifest), ...before };
  return Object.fromEntries(plainSettings(manifest).map((s) => [s.key, s.key in input ? readValue(s, input[s.key]) : (known[s.key] ?? null)]));
}

/** Checks one secret. An address has to be on one of its hosts. */
export function readSecret(manifest: PluginManifest, settings: SettingValues, key: string, raw: string): string {
  const s = manifest.settings.find((x) => x.key === key);
  if (!s || !isSecret(s)) throw new SettingError(key, "This plugin has no such secret.");
  const text = raw.trim();
  if (text.length > 5000) throw new SettingError(key, `${s.label}: at most 5000 characters.`);
  if (s.type === "secretUrl" && text) {
    readUrl(s, text);
    if (!hostAllowed(s.hosts, settings, new URL(text))) throw new SettingError(key, `${s.label}: the address has to be on ${s.hosts.join(" or ")}.`);
  }
  return text;
}

/** Required settings that are still empty, as labels. */
export function missingSettings(manifest: Pick<PluginManifest, "settings">, settings: SettingValues, secretsSet: readonly string[]): string[] {
  return manifest.settings
    .filter((s) => "required" in s && s.required && (isSecret(s) ? !secretsSet.includes(s.key) : settings[s.key] === null || settings[s.key] === undefined || settings[s.key] === ""))
    .map((s) => s.label);
}

/** Whether an address is on one of these hosts (see `hosts` in the manifest). */
export function hostAllowed(hosts: readonly string[], settings: SettingValues, url: URL): boolean {
  const name = url.hostname.replace(/\.$/, "").toLowerCase();
  return hosts.some((h) => {
    const key = /^\{(.+)\}$/.exec(h)?.[1];
    if (key) {
      const typed = URL.parse(String(settings[key] ?? ""));
      // The whole origin: a port or plain http is only allowed when someone typed it.
      return !!typed && typed.origin !== "null" && typed.origin === url.origin;
    }
    if (url.protocol !== "https:" || url.port) return false;
    return h.startsWith("*.") ? name.endsWith(h.slice(1)) && name.length > h.length - 1 : name === h;
  });
}

/** Where one secret may go. Without hosts of its own: wherever the plugin may. */
export function secretHosts(manifest: PluginManifest, key: string): readonly string[] {
  const s = manifest.settings.find((x) => x.key === key);
  if (!s || !isSecret(s)) return [];
  return ("hosts" in s ? s.hosts : undefined) ?? manifest.hosts;
}
