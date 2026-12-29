import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { apiAs } from "./helpers";

// A tester records a retest with its proof in one go: a pasted exchange and a
// pasted screenshot. The owner sees it under the retest, not what is internal.
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC";

type Finding = { id: string; status: string; retests: { id: string; result: string }[]; evidence: { id: string; kind: string; request: string; retestId: string | null; assetId: string | null; internal: boolean }[] };

test("a retest is recorded together with its proof", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const owner = await apiAs(playwright, baseURL!, "owner");
  const { items } = (await (await owner.get("/api/findings")).json()) as { items: { id: string; status: string }[] };
  const id = items.find((f) => f.status === "open" || f.status === "in_progress")!.id;
  const finding = async (as = admin) => (await (await as.get(`/api/findings/${id}`)).json()) as Finding;
  const before = await finding();
  const added = async () => {
    const f = await finding();
    return f.evidence.filter((e) => !before.evidence.some((b) => b.id === e.id));
  };
  try {
    expect((await admin.post(`/api/findings/${id}/retests`, { data: { result: "failed" } })).status(), "still open needs a reason").toBe(400);
    expect((await admin.post(`/api/findings/${id}/retests`, { data: { result: "failed", note: "x", evidence: [{ kind: "image" }] } })).status(), "an image needs a file").toBe(400);
    expect((await owner.post(`/api/findings/${id}/retests`, { data: { result: "passed" } })).status(), "owners don't judge their own fix").toBe(403);
    expect((await finding()).retests, "nothing is saved halfway").toHaveLength(before.retests.length);

    await page.goto(`/findings/${id}`);
    await page.getByRole("button", { name: "Record retest result" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Still open", { exact: true }).click();
    await dialog.getByLabel("Evidence (optional)").evaluate((el) => {
      const data = new DataTransfer();
      data.setData("text/plain", "GET /api/invoices/1043 HTTP/1.1\nHost: portal.example\nCookie: session=0123456789abcdef\n\nHTTP/1.1 200 OK\n\n{}");
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await expect(dialog.getByText("GET /api/invoices/1043 → 200 OK")).toBeVisible();
    // A screenshot can be pasted while the cursor is in the notes.
    await dialog.getByLabel("What still fails").evaluate((el, png) => {
      const data = new DataTransfer();
      data.items.add(new File([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], "invoice.png", { type: "image/png" }));
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    }, PNG);
    await expect(dialog.getByText("invoice.png")).toBeVisible();
    await dialog.getByLabel("What still fails").fill("The invoice of another customer still opens.");
    await expectNoHorizontalOverflow(page);
    // One retest less to do, so the menu asks for its numbers again.
    const menu = page.waitForResponse((r) => r.url().endsWith("/api/home?counts=1"));
    await dialog.getByRole("button", { name: "Save result" }).click();
    await menu;
    await expect(dialog).toHaveCount(0);

    const f = await finding();
    const retest = f.retests.find((r) => !before.retests.some((b) => b.id === r.id) || before.retests.some((b) => b.id === r.id && b.result !== r.result))!;
    expect(retest.result).toBe("failed");
    const proof = await added();
    expect(proof.map((e) => [e.kind, e.retestId]).sort()).toEqual([["http", retest.id], ["image", retest.id]]);
    expect(proof.find((e) => e.kind === "http")!.request).toContain("session=012345…");

    // The owner can open it, picture included; internal proof stays with the testers.
    const image = proof.find((e) => e.kind === "image")!;
    expect((await finding(owner)).evidence.map((e) => e.id)).toContain(image.id);
    expect((await owner.get(`/api/assets/${image.assetId}`)).status()).toBe(200);
    expect((await admin.post(`/api/findings/${id}/retests`, { data: { result: "failed", note: "Again", evidence: [{ kind: "text", body: "ours", internal: true }] } })).status()).toBe(200);
    const ours = (await added()).find((e) => e.internal)!;
    expect((await finding(owner)).evidence.map((e) => e.id)).not.toContain(ours.id);
  } finally {
    for (const e of await added()) await admin.delete(`/api/evidence/${e.id}`);
    await admin.dispose();
    await owner.dispose();
  }
});
