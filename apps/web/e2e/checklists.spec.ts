import { randomBytes } from "node:crypto";
import { addAll, db, there } from "@flawtrail/db";
import { PEOPLE, seedAdmin, storageFor } from "./env";
import { expect, hydrated, test } from "./fixtures";

// The checklists of an engagement, answered with the keyboard.

test.use({ storageState: storageFor("tester") });

test("a status set with a key shows at once, and stays", async ({ page, isMobile }) => {
  test.skip(isMobile, "there are no keys on a phone");
  seedAdmin(); // loads .env, so the database address is known
  const tester = there(await db.User.select("id").first({ email: PEOPLE.tester }));
  const items = ["Session ends after sign-out", "Errors say nothing about the server"].map((title, order) => ({ title, order }));
  const work = await db.Engagement.select("id").create({
    code: `CHK-${randomBytes(3).toString("hex")}`, title: "Checked with keys", type: "web_app", status: "active", label: "internal",
    members: (m) => m.create({ userId: tester.id, role: "tester" }),
  });
  const list = await db.EngagementChecklist.select("id").create({ engagementId: work.id, name: "Web app" });
  await addAll(db, "ChecklistItem", items.map((item) => ({ ...item, checklistId: list.id })));
  try {
    await page.goto(`/engagements/${work.id}/checklists`);
    await hydrated(page);
    const status = (title: string) => page.locator("[data-check]", { hasText: title }).getByRole("button", { name: /^Status:/ });
    await expect(status(items[0]!.title)).toHaveText("Not tested");
    await page.keyboard.press("j");
    await page.keyboard.press("3");
    await expect(status(items[0]!.title)).toHaveText("Passed");
    await expect(page.getByText("1 of 2 checked")).toBeVisible();
    await page.keyboard.press("4");
    await expect(status(items[0]!.title)).toHaveText("Failed");
    await expect(status(items[1]!.title)).toHaveText("Not tested");
    await expect.poll(async () => (await db.ChecklistItem.first({ checklistId: list.id, title: items[0]!.title }))?.status).toBe("fail");
    await page.reload();
    await expect(status(items[0]!.title)).toHaveText("Failed");
  } finally {
    await db.Engagement.where({ id: work.id }).deleteFirst();
  }
});
