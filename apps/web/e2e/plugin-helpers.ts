import type { APIRequestContext } from "@playwright/test";
import { expect } from "@playwright/test";
import type { PluginManifestInput } from "@flawtrail/plugin-kit";
import { writePackage, type PluginView } from "@flawtrail/plugin-kit/package";

// Plugins made for a test, and the calls to install and use them.

/** A plugin file with this backend, given as the object definePlugin takes, in plain JavaScript. */
export function pluginFile(manifest: Partial<PluginManifestInput> & { id: string }, backend: string, views: Record<string, PluginView> = {}, about: { readme?: string; icon?: string; images?: Record<string, Buffer> } = {}): string {
  const full = { name: manifest.id, version: "1.0.0", api: 1, description: "For a test.", publisher: "Tests", license: "MIT", ...manifest };
  return writePackage({ manifest: full, server: `var __plugin = { default: ${backend} };`, views, readme: about.readme, iconSvg: about.icon, images: Object.fromEntries(Object.entries(about.images ?? {}).map(([path, b]) => [path, b.toString("base64")])) });
}

export async function installFile(admin: APIRequestContext, file: string): Promise<{ id: string; enabled: boolean; missing: string[] }> {
  const { manifest } = JSON.parse(file) as { manifest: PluginManifestInput };
  const r = await admin.post("/api/plugins", { data: { choice: { source: "file", file }, approved: { permissions: manifest.permissions ?? [], hosts: manifest.hosts ?? [], tools: (manifest.tools ?? []).map((t) => `${t.level}:${t.id}`) } } });
  expect(r.ok(), await r.text()).toBe(true);
  return r.json();
}

/** Installs one that comes with Flawtrail, approving what it asks for. */
export async function installBundled(admin: APIRequestContext, id: string): Promise<void> {
  const { available } = (await (await admin.get("/api/plugins")).json()) as { available: { id: string; versions: { sha256: string; source: string }[] }[] };
  const version = available.find((a) => a.id === id)?.versions.find((v) => v.source === "bundled");
  const choice = { source: "bundled", id, sha256: version!.sha256 };
  const about = await (await admin.post("/api/plugins/inspect", { data: { choice } })).json();
  const r = await admin.post("/api/plugins", { data: { choice, approved: { permissions: about.permissions.map((p: { key: string }) => p.key), hosts: about.hosts, tools: about.tools.map((t: { key: string }) => t.key) } } });
  expect(r.ok(), await r.text()).toBe(true);
}

export const remove = (admin: APIRequestContext, id: string) => admin.delete(`/api/plugins/${id}`);

/** Runs something of a plugin as whoever `api` is. */
export async function run(api: APIRequestContext, id: string, data: { kind?: "action" | "panel" | "widget" | "call"; name: string; engagementId?: string; findingId?: string; input?: unknown }) {
  const r = await api.post(`/api/plugins/${id}/run`, { data: { kind: "call", ...data } });
  return { status: r.status(), body: await r.json().catch(() => null) };
}
