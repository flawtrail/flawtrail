import { mkdirSync } from "node:fs";
import { request, type FullConfig } from "@playwright/test";
import { CATALOG_URL, serveCatalog } from "./catalog";
import { AUTH_DIR, PEOPLE, seedAdmin, storageFor } from "./env";

// Signs in once per person the tests play (admin, a tester, a system owner, a
// consultant) and stores each session. Four sign-ins per run keep well under
// the sign-in rate limit.
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]!.use.baseURL!;
  // The seed password is for this computer only.
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(baseURL).hostname)) throw new Error(`These tests sign in with the seed password, so they only run against localhost, not ${baseURL}.`);
  const admin = seedAdmin();
  mkdirSync(AUTH_DIR, { recursive: true });
  const people: [Parameters<typeof storageFor>[0], string][] = [["admin", admin.email], ...(Object.entries(PEOPLE) as [keyof typeof PEOPLE, string][])];
  for (const [who, email] of people) {
    const ctx = await request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } });
    const res = await ctx.post("/api/auth/login", { data: { email, password: admin.password } });
    if (!res.ok()) throw new Error(`Signing in as ${who} failed (${res.status()}): ${await res.text()}. Run pnpm db:seed.`);
    await ctx.storageState({ path: storageFor(who) });
    await ctx.dispose();
  }
  if (process.env.PLUGIN_CATALOG_URL !== CATALOG_URL) return;
  const catalog = await serveCatalog();
  return () => new Promise<void>((done) => void catalog.close(() => done()));
}
