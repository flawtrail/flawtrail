import { test as base, expect, type APIRequestContext } from "@playwright/test";
import { storageFor } from "./env";

// Who sees what, checked through the API with each person's own session:
// system owners see only findings released for their systems; consultants
// only the engagements they are on; nobody outside the team learns about
// triage, QA states or internal discussion. Read-only: safe to run against
// any seeded database.

const test = base.extend<{ as: (who: Parameters<typeof storageFor>[0]) => Promise<APIRequestContext> }>({
  as: async ({ playwright, baseURL }, use) => {
    const made: APIRequestContext[] = [];
    await use(async (who) => {
      const ctx = await playwright.request.newContext({ baseURL, storageState: storageFor(who), extraHTTPHeaders: { origin: baseURL! } });
      made.push(ctx);
      return ctx;
    });
    for (const c of made) await c.dispose();
  },
});
test.skip(({ isMobile }) => isMobile, "API checks don't depend on the screen");

interface EngagementRow {
  id: string;
  code: string;
}
interface FindingRow {
  id: string;
  state: string | null;
  releasedAt: string | null;
  engagement: { id: string; code: string };
}

async function json<T>(ctx: APIRequestContext, url: string): Promise<T> {
  const res = await ctx.get(url);
  expect(res.status(), `GET ${url}`).toBe(200);
  return (await res.json()) as T;
}

test("a system owner sees only delivered engagements of their systems", async ({ as }) => {
  const admin = await as("admin");
  const owner = await as("owner");
  const all = (await json<{ items: EngagementRow[] }>(admin, "/api/engagements?status=all")).items;
  const byCode = Object.fromEntries(all.map((e) => [e.code, e.id]));
  const seen = (await json<{ items: EngagementRow[] }>(owner, "/api/engagements?status=all")).items.map((e) => e.code);
  // Maria owns the customer portal (delivered) and the mobile app (in testing right now).
  expect(seen).toContain("PT-26-011");
  expect(seen).not.toContain("PT-26-016");
  expect(seen).not.toContain("PT-26-014");
  expect((await owner.get(`/api/engagements/${byCode["PT-26-016"]}`)).status()).toBe(404);
  expect((await owner.get(`/api/engagements/${byCode["PT-26-014"]}`)).status()).toBe(404);
});

test("a system owner's findings are released ones, without QA details", async ({ as }) => {
  const owner = await as("owner");
  const { items } = await json<{ items: FindingRow[] }>(owner, "/api/findings?scope=owned");
  expect(items.length).toBeGreaterThan(0);
  for (const f of items) {
    expect(f.releasedAt, `${f.engagement.code} finding ${f.id}`).not.toBeNull();
    expect(f.state, "QA state is the team's business").toBeNull();
  }
  const detail = await json<{ state: unknown; source?: unknown; access: { view: string; canEdit: boolean } }>(owner, `/api/findings/${items[0]!.id}`);
  expect(detail.access.view).toBe("released");
  expect(detail.access.canEdit).toBe(false);
  expect(detail.state).toBeNull();
  const threads = await json<{ items: { visibility: string }[]; canSeeInternal: boolean }>(owner, `/api/findings/${items[0]!.id}/threads`);
  expect(threads.canSeeInternal).toBe(false);
  expect(threads.items.every((t) => t.visibility === "shared")).toBe(true);
});

test("a system owner can't open unreleased findings, even by id", async ({ as }) => {
  const admin = await as("admin");
  const owner = await as("owner");
  const { items } = await json<{ items: FindingRow[] }>(admin, "/api/findings?scope=all");
  const hidden = items.find((f) => f.engagement.code === "PT-26-016");
  expect(hidden, "the seed has findings on the app in PT-26-016").toBeTruthy();
  expect((await owner.get(`/api/findings/${hidden!.id}`)).status()).toBe(404);
  const search = await json<{ findings: { id: string }[] }>(owner, `/api/search?q=${encodeURIComponent("readings")}`);
  expect(search.findings.map((f) => f.id)).not.toContain(hidden!.id);
});

test("a consultant sees only the engagements they are on", async ({ as }) => {
  const admin = await as("admin");
  const consultant = await as("consultant");
  const all = (await json<{ items: EngagementRow[] }>(admin, "/api/engagements?status=all")).items;
  const seen = (await json<{ items: EngagementRow[] }>(consultant, "/api/engagements?status=all")).items.map((e) => e.code).sort();
  expect(seen).toEqual(["PT-26-014", "PT-27-001"]);
  const other = all.find((e) => e.code === "PT-26-011")!;
  expect((await consultant.get(`/api/engagements/${other.id}`)).status()).toBe(404);
  expect((await consultant.get(`/api/engagements/${other.id}/findings`)).status()).toBe(404);
});

test("a tester can't change a finding outside their engagements", async ({ as }) => {
  const admin = await as("admin");
  const tester = await as("tester");
  // Jonas isn't on the payments API test.
  const { items } = await json<{ items: FindingRow[] }>(admin, "/api/findings?scope=all");
  const pay = items.find((f) => f.engagement.code === "PT-26-014" && f.state && f.state !== "triage")!;
  const res = await tester.patch(`/api/findings/${pay.id}`, { data: { title: "Should not change" } });
  expect([403, 404]).toContain(res.status());
});

test("agent tokens are the only way into the agent API", async ({ as, playwright, baseURL }) => {
  const admin = await as("admin");
  // A browser session doesn't open the agent API…
  expect((await admin.get("/api/v1/me")).status()).toBe(401);
  // …and a made-up token doesn't either.
  // An explicit empty session: inside a test, new contexts otherwise start with the config's (the admin's).
  const anon = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { authorization: "Bearer sk_not-a-real-token-at-all-000000000000000" } });
  expect((await anon.get("/api/v1/me")).status()).toBe(401);
  expect((await anon.get("/api/engagements")).status()).toBe(401);
  await anon.dispose();
});
