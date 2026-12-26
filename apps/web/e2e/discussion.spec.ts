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
    await expect(said(page).nth(2)).toContainText("Answers Admin: “Do we name the test accounts?”");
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
    await page.getByRole("menuitem", { name: "Delete with the answers" }).click();
    await expect(said(page)).toHaveCount(1);
  } finally {
    // What was delivered can only be closed.
    await admin.post(`/api/engagements/${e.id}/status`, { data: { status: "closed" } });
    await admin.dispose();
    await owner.dispose();
  }
});
