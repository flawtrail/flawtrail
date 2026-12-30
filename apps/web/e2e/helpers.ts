import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { APIRequestContext, Page, PlaywrightWorkerArgs } from "@playwright/test";
import { storageFor } from "./env";

// API access as one of the seeded people, for setting up and cleaning up
// around what a test does in the browser.
export async function apiAs(playwright: PlaywrightWorkerArgs["playwright"], baseURL: string, who: Parameters<typeof storageFor>[0]): Promise<APIRequestContext> {
  return playwright.request.newContext({ baseURL, storageState: storageFor(who), extraHTTPHeaders: { origin: baseURL } });
}

/** The seeded engagements by code (PT-26-011 …) → id. */
export async function engagementIds(api: APIRequestContext): Promise<Record<string, string>> {
  const res = await api.get("/api/engagements?status=all");
  if (!res.ok()) throw new Error(`Listing engagements failed (${res.status()})`);
  const { items } = (await res.json()) as { items: { id: string; code: string }[] };
  return Object.fromEntries(items.map((e) => [e.code, e.id]));
}

/** Every page in app/pages as its address, with [id] for what is one of many. A new one is in it by itself. */
export const pagesBut = (leftOut: RegExp): string[] => {
  const files = readdirSync(fileURLToPath(new URL("../app/pages", import.meta.url)), { recursive: true, encoding: "utf8" }).map((file) => file.replaceAll("\\", "/"));
  // inventory.vue is only the frame around inventory/index.vue: one address.
  return [...new Set(files.filter((file) => file.endsWith(".vue") && !leftOut.test(file)).map((file) => `/${file}`.replace(/(\/index)?\.vue$/, "") || "/"))];
};

/** Puts something seeded in the place of every [id], and the given engagement for an engagement. */
export async function seededIn(admin: APIRequestContext, engagement: string): Promise<(path: string) => string> {
  const first = async (path: string) => {
    const found = (await (await admin.get(path)).json()) as { id: string }[] | { [list: string]: { id: string }[] };
    return (Array.isArray(found) ? found : (Object.values(found).find((v) => Array.isArray(v) && v[0]?.id) ?? []))[0]?.id;
  };
  const asset = async () => {
    const { items } = (await (await admin.get("/api/customers")).json()) as { items: { id: string; key: string }[] };
    return first(`/api/inventory/assets?customer=${items.find((c) => c.key === "ASTER")!.id}&q=10.42.16.24`);
  };
  const one: Record<string, string | undefined> = {
    engagements: engagement,
    findings: await first(`/api/engagements/${engagement}/findings`),
    fid: await first(`/api/engagements/${engagement}/findings`),
    ask: await first("/api/test-requests?side=team"),
    customers: await first("/api/customers"),
    systems: await first("/api/systems"),
    people: await first("/api/people"),
    checklists: await first("/api/checklist-templates"),
    components: await first("/api/components"),
    templates: await first("/api/finding-templates"),
    themes: await first("/api/themes"),
    inventory: await asset(),
  };
  return (path) =>
    path.replace(/([\w-]+)\/\[(\w+)\]/g, (_, of: string, name: string) => {
      const id = one[name] ?? one[of];
      if (!id) throw new Error(`Nothing seeded for ${path}. Say in seededIn what to open, or leave it out.`);
      return `${of}/${id}`;
    });
}

/** Both together: the address of every page, with something in it. */
export const everyPage = async (admin: APIRequestContext, engagement: string, leftOut: RegExp): Promise<string[]> => pagesBut(leftOut).map(await seededIn(admin, engagement));

/** As a link in the app does it: the page is made in the browser. It doesn't wait for the page, which may ask first whether to leave. */
export const goInApp = (page: Page, to: string) =>
  page.evaluate((path) => {
    const root = document.querySelector("#__nuxt") as unknown as { __vue_app__: { config: { globalProperties: { $router: { push: (to: string) => unknown } } } } };
    void root.__vue_app__.config.globalProperties.$router.push(path);
  }, to);
