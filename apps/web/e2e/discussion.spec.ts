import type { APIRequestContext, Page } from "@playwright/test";
import { storageFor } from "./env";
import { expect, test } from "./fixtures";
import { apiAs } from "./helpers";

// The discussion of a finding is one line through everything that was said. What
// only the team can read stands out there, and isn't there at all for an owner.
test.use({ storageState: storageFor("admin") });

const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
async function post<T = { id: string }>(api: APIRequestContext, url: string, data: Record<string, unknown> = {}): Promise<T> {
  const r = await api.post(url, { data });
  expect(r.ok(), `${url} ${r.status()} ${r.ok() ? "" : await r.text()}`).toBe(true);
  return (await r.json()) as T;
}
const said = (page: Page) => page.locator("#finding-discussion li article");

test("everything that was said is one line, and internal comments stand out", async ({ page, playwright, baseURL, browser }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const owner = await apiAs(playwright, baseURL!, "owner");
  const { systems } = (await (await admin.get("/api/workspace")).json()) as { systems: { id: string; key: string }[] };
  const systemId = systems.find((s) => s.key === "PORTAL")!.id;
  const e = await post(admin, "/api/engagements", { title: `Discussion (e2e ${Date.now()})`, type: "web_app", systemIds: [systemId] });
  try {
    await post(admin, `/api/engagements/${e.id}/status`, { status: "active" });
    const f = await post(admin, `/api/engagements/${e.id}/findings`, { title: "Invoices of others can be opened", severity: "high", systemId, description: doc("x") });
    for (const to of ["in_review", "ready"]) await post(admin, `/api/findings/${f.id}/transition`, { to });
    await page.goto(`/engagements/${e.id}/findings/${f.id}`);

    // Before it is released everything is internal: said once, and nothing is marked.
    const box = page.locator("#finding-discussion");
    const write = box.getByPlaceholder("Leave a comment");
    await write.fill("Do we name the test accounts?");
    await write.press("Control+Enter");
    await expect(said(page)).toHaveCount(1);
    await expect(box.getByText("Internal: only the team can read this")).toBeVisible();
    await expect(said(page).getByText("Internal", { exact: true })).toHaveCount(0);

    await post(admin, `/api/engagements/${e.id}/deliver`);
    await post(owner, `/api/findings/${f.id}/threads`, { body: "We fixed it yesterday.\n\n\nCan you test it again?", visibility: "shared" });
    await page.reload();
    await expect(said(page)).toHaveCount(2);
    await expect(said(page).nth(0).getByText("Internal", { exact: true })).toBeVisible();
    await expect(said(page).nth(1).getByText("Internal", { exact: true })).toHaveCount(0);
    await expect(said(page).nth(1).locator("p", { hasText: "Can you test it again?" })).toHaveText("Can you test it again?");

    // An answer belongs to its own conversation, wherever that is in the line, and has the same readers.
    await said(page).nth(0).getByRole("button", { name: "Reply" }).click();
    await box.getByPlaceholder("Reply").fill("No, only their roles.");
    await box.getByPlaceholder("Reply").press("Control+Enter");
    await expect(said(page)).toHaveCount(3);
    await expect(said(page).nth(2)).toContainText("Replies to Admin: “Do we name the test accounts?”");
    await expect(said(page).nth(2).getByText("Internal", { exact: true })).toBeVisible();
    await expect(said(page).nth(0).getByRole("button", { name: "Reply" })).toHaveCount(0);
    expect(await box.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);

    // The owner sees what is shared, and no word about the rest.
    const theirs = await browser.newContext({ baseURL, storageState: storageFor("owner") });
    const p = await theirs.newPage();
    await p.goto(`/findings/${f.id}`);
    await expect(p.getByText("Can you test it again?")).toBeVisible();
    for (const word of ["Do we name the test accounts?", "only their roles", "Internal"]) await expect(p.getByText(word)).toHaveCount(0);
    await theirs.close();

    // Resolving takes the whole conversation out of the line.
    await said(page).nth(2).getByRole("button", { name: "Resolve" }).click();
    await expect(said(page)).toHaveCount(1);
    await box.getByRole("button", { name: "Show 1 resolved" }).click();
    await expect(said(page)).toHaveCount(3);
    await expect(said(page).nth(0).getByText("Resolved", { exact: true })).toBeVisible();
    // And whoever began it can take it away, answers and all.
    await said(page).nth(0).hover();
    await said(page).nth(0).getByRole("button", { name: "Comment actions" }).click();
    await page.getByRole("menuitem", { name: "Delete with replies" }).click();
    await expect(said(page)).toHaveCount(1);
  } finally {
    // What was delivered can only be closed.
    await admin.post(`/api/engagements/${e.id}/status`, { data: { status: "closed" } });
    await admin.dispose();
    await owner.dispose();
  }
});

test("an internal comment can be shared later, and what it answers stays with the team", async ({ page, playwright, baseURL, browser }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const tester = await apiAs(playwright, baseURL!, "tester");
  const owner = await apiAs(playwright, baseURL!, "owner");
  const { systems } = (await (await admin.get("/api/workspace")).json()) as { systems: { id: string; key: string }[] };
  const systemId = systems.find((s) => s.key === "PORTAL")!.id;
  const idOf = async (as: APIRequestContext) => ((await (await as.get("/api/auth/me")).json()) as { user: { id: string } }).user.id;
  const e = await post(admin, "/api/engagements", { title: `Shared later (e2e ${Date.now()})`, type: "web_app", systemIds: [systemId] });
  interface Thread { id: string; visibility: string; comments: { id: string; body: string; answersId: string | null; answersInternal: boolean; sharedAt: string | null; createdAt: string }[] }
  try {
    const team = await admin.put(`/api/engagements/${e.id}/team`, { data: { members: [{ userId: await idOf(admin), role: "lead" }, { userId: await idOf(tester), role: "tester" }] } });
    expect(team.ok(), await team.text()).toBe(true);
    await post(admin, `/api/engagements/${e.id}/status`, { status: "active" });
    const f = await post(admin, `/api/engagements/${e.id}/findings`, { title: "Invoices of others can be opened", severity: "high", systemId, description: doc("x") });
    const threads = async (as: APIRequestContext) => ((await (await as.get(`/api/findings/${f.id}/threads`)).json()) as { items: Thread[] }).items;
    const refused = async (as: APIRequestContext, comment: string) => (await as.post(`/api/comments/${comment}/share`)).status();
    const { id: thread } = await post(tester, `/api/findings/${f.id}/threads`, { body: "Kelpie's gateway logs this. Do we say so?" });
    const { id: answer } = await post(admin, `/api/threads/${thread}/comments`, { body: "Turn on the check in the gateway first." });
    const { id: later } = await post(tester, `/api/threads/${thread}/comments`, { body: "Good, and never mention the logs." });
    const question = (await threads(tester))[0]!.comments[0]!.id;

    // Nothing reaches an owner before the finding does.
    expect(await refused(admin, answer)).toBe(409);
    for (const to of ["in_review", "ready"]) await post(admin, `/api/findings/${f.id}/transition`, { to });
    await post(admin, `/api/engagements/${e.id}/deliver`);
    // Only your own words, and an owner isn't told that there is a comment.
    expect(await refused(admin, question)).toBe(403);
    expect(await refused(owner, answer)).toBe(404);
    expect(await threads(owner)).toEqual([]);

    await page.goto(`/engagements/${e.id}/findings/${f.id}`);
    await expect(page.locator("html[data-hydrated]")).toBeAttached();
    const mine = said(page).nth(1);
    await mine.hover();
    await mine.getByRole("button", { name: "Comment actions" }).click();
    await page.getByRole("menuitem", { name: "Share with owners and assignees" }).click();
    const dialog = page.getByRole("dialog", { name: "Share this comment with the owners and assignees?" });
    await expect(dialog.getByText("Turn on the check in the gateway first.")).toBeVisible();
    await expect(dialog.getByText("Replies to an internal comment", { exact: true })).toBeVisible();
    await expect(dialog.getByText("Kelpie")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Share", exact: true }).click();
    await expect(dialog).toHaveCount(0);

    // It stays where it was said, no longer internal, and those around it are.
    await expect(said(page)).toHaveCount(3);
    await expect(mine.getByText("was internal")).toBeVisible();
    await expect(mine.getByText("Internal", { exact: true })).toHaveCount(0);
    for (const n of [0, 2]) await expect(said(page).nth(n).getByText("Internal", { exact: true })).toBeVisible();
    const [internal, shared] = await threads(admin);
    expect(internal!.comments.map((c) => [c.id, c.answersId])).toEqual([[question, null], [later, answer]]);
    expect(shared!.comments.map((c) => [c.id, c.answersId])).toEqual([[answer, question]]);
    expect(await refused(admin, answer)).toBe(409);

    // The owner reads it as something said now, and nothing gives away what it answers.
    const got = await owner.get(`/api/findings/${f.id}/threads`);
    const text = await got.text();
    for (const secret of ["Kelpie", "never mention", question, later, thread]) expect(text).not.toContain(secret);
    const [theirs] = (JSON.parse(text) as { items: Thread[] }).items;
    expect(theirs!.comments[0]).toMatchObject({ answersInternal: true, answersId: null, sharedAt: null, createdAt: shared!.comments[0]!.sharedAt });
    const activity = await (await owner.get(`/api/findings/${f.id}/activity`)).text();
    for (const secret of ["internal", "Internal", thread]) expect(activity).not.toContain(secret);
    const context = await browser.newContext({ baseURL, storageState: storageFor("owner") });
    const p = await context.newPage();
    await p.goto(`/findings/${f.id}`);
    const read = p.getByRole("article").filter({ hasText: "Turn on the check in the gateway first." });
    await expect(read.getByText("Replies to an internal comment", { exact: true })).toBeVisible();
    await expect(p.getByText("Kelpie")).toHaveCount(0);
    await context.close();

    // Shared as well, the first one is a comment like any other, and the answer says whose it answers.
    await post(tester, `/api/comments/${question}/share`);
    const both = await threads(owner);
    expect(both.flatMap((t) => t.comments.map((c) => [c.body.slice(0, 6), c.answersId, c.answersInternal]))).toEqual([["Turn o", question, false], ["Kelpie", null, false]]);
    expect((await threads(admin)).find((t) => t.visibility === "internal")!.comments.map((c) => c.id)).toEqual([later]);
    // The last one takes its empty conversation along.
    await post(tester, `/api/comments/${later}/share`);
    expect((await threads(admin)).map((t) => t.visibility)).toEqual(["shared", "shared", "shared"]);
  } finally {
    await admin.post(`/api/engagements/${e.id}/status`, { data: { status: "closed" } });
    await Promise.all([admin.dispose(), tester.dispose(), owner.dispose()]);
  }
});

test.describe("a colleague", () => {
  test.use({ storageState: storageFor("tester") });
  test("who only reads can answer, and isn't offered to resolve what others started", async ({ page, playwright, baseURL }) => {
    const admin = await apiAs(playwright, baseURL!, "admin");
    const e = await post(admin, "/api/engagements", { title: `Resolving (e2e ${Date.now()})`, type: "web_app" });
    try {
      const { sections } = (await (await admin.get(`/api/engagements/${e.id}/report`)).json()) as { sections: { id: string }[] };
      const f = await post(admin, `/api/engagements/${e.id}/findings`, { title: "Orders of others can be opened", severity: "high", description: doc("x") });
      const inReport = await post(admin, `/api/engagements/${e.id}/threads`, { field: sections[0]!.id, quote: "", body: "Is this the right order?" });
      await post(admin, `/api/findings/${f.id}/threads`, { body: "Check the second request again.", visibility: "internal" });

      await page.goto(`/engagements/${e.id}/findings/${f.id}`);
      await expect(said(page).getByRole("button", { name: "Reply" })).toBeVisible();
      await expect(said(page).getByRole("button", { name: "Resolve" })).toHaveCount(0);
      await said(page).getByRole("button", { name: "Reply" }).click();
      await page.getByPlaceholder("Reply").fill("I did, it still works.");
      await page.getByPlaceholder("Reply").press("Control+Enter");
      await expect(said(page)).toHaveCount(2);

      // What the page doesn't offer, the server refuses too.
      const { items: threads } = (await (await page.request.get(`/api/engagements/${e.id}/threads`)).json()) as { items: { id: string; canResolve: boolean }[] };
      expect(threads.map((t) => [t.id, t.canResolve])).toEqual([[inReport.id, false]]);
      expect((await page.request.patch(`/api/threads/${inReport.id}`, { data: { resolved: true }, headers: { origin: baseURL! } })).status()).toBe(403);
    } finally {
      await admin.delete(`/api/engagements/${e.id}`);
      await admin.dispose();
    }
  });
});
