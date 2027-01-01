import { readFile } from "node:fs/promises";
import { test, expect, expectNoHorizontalOverflow, isMobile } from "./fixtures";
import { agentWith, rpc, use } from "./agent-helpers";
import { apiAs, engagementIds } from "./helpers";
import { installBundled, remove } from "./plugin-helpers";

test("engagement debrief, private notes, Slidev download and scoped MCP tools", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const { installed } = await (await admin.get("/api/plugins")).json();
  const prior = installed.find((p: { id: string }) => p.id === "debrief");
  if (!prior) await installBundled(admin, "debrief");
  const change = async (agentTools: boolean) => {
    expect((await admin.patch("/api/plugins/debrief", { data: { agentTools } })).ok()).toBeTruthy();
  };
  const ids = await engagementIds(admin);
  const review = ids["PT-26-011"]!;
  const engagement = ids["PT-26-016"]!;
  const agent = await agentWith(playwright, baseURL!, admin, "read");
  const frame = page.frameLocator('iframe[src*="/api/plugins/debrief/views/slides"]');
  const click = (name: string) => frame.getByRole("button", { name, exact: true }).click();
  const title = frame.locator("article h2");
  const note = "Private presenter reminder";
  const shot = async (name: string) => {
    await expectNoHorizontalOverflow(page);
    expect(await frame.locator("html").evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    expect(await frame.locator("article").evaluate(el => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    if (process.env.DEBRIEF_SHOTS) {
      await frame.locator("article").evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)).then(() => true));
      await page.screenshot({ path: process.env.DEBRIEF_SHOTS + "/debrief-" + name + "-" + (isMobile(page) ? "mobile" : "desktop") + ".png", animations: "disabled", scale: "css" });
    }
  };
  const remote = new Set<string>();
  page.on("request", r => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== new URL(baseURL!).origin) remote.add(new URL(r.url()).origin);
  });
  try {
    await page.goto("/engagements/" + review + "/plugins/debrief/slides");
    await expect(frame.owner()).toHaveAttribute("sandbox", "allow-scripts");
    await expect(title).toHaveText("Customer portal");
    await shot("opening");
    await frame.getByLabel("Speaker notes").fill(note);
    await expect(frame.getByText("Saved", { exact: true })).toBeVisible();
    await page.reload();
    await expect(frame.getByLabel("Speaker notes")).toHaveValue(note);
    if (isMobile(page)) {
      await frame.locator("article").evaluate(el => {
        const start = new Touch({ identifier: 1, target: el, clientX: 275, clientY: 80 });
        const end = new Touch({ identifier: 1, target: el, clientX: 100, clientY: 82 });
        el.dispatchEvent(new TouchEvent("touchstart", { touches: [start] }));
        el.dispatchEvent(new TouchEvent("touchend", { changedTouches: [end] }));
      });
    } else await click("Next slide");
    await expect(title).toContainText("released finding");
    await expect(frame.getByLabel("Speaker notes")).toHaveValue("");
    await shot("summary");
    await click("Technical");
    await click("Slide 3 · Key finding");
    await expect(frame.locator("article")).toContainText("Details");
    await shot("technical");
    await click("Present");
    await expect(frame.getByLabel("Speaker notes")).toHaveCount(0);
    await expect(page.getByText("From the plugin Debrief", { exact: true })).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(frame.locator("article")).toContainText("Action plan");
    await expect.poll(async () => (await frame.owner().boundingBox())?.x).toBe(0);
    await shot("present");
    await page.keyboard.press("Escape");
    await expect(frame.getByLabel("Speaker notes")).toBeVisible();
    await click("Present");
    await page.getByRole("button", { name: "Close", exact: true }).last().click();
    await expect(frame.getByLabel("Speaker notes")).toBeVisible();
    await click("Refresh findings");
    await expect(frame.getByRole("button", { name: "Refresh findings" })).toBeEnabled();
    const download = page.waitForEvent("download");
    await click("Download slides.md");
    const file = await download;
    expect(file.suggestedFilename()).toBe("slides.md");
    if (process.env.DEBRIEF_SHOTS) await file.saveAs(process.env.DEBRIEF_SHOTS + "/debrief-sample.md");
    const text = await readFile(await file.path(), "utf8");
    expect(text).toContain("layout: cover");
    expect(text).not.toContain(note);
    await change(true);
    const outline = await use(agent.api, "debrief_outline", { engagement });
    expect(outline.error).toBeFalsy();
    expect(outline.value?.href).toBe("/engagements/" + engagement + "/plugins/debrief/slides");
    expect(outline.text).not.toContain(note);
    const source = await use(agent.api, "debrief_markdown", { engagement, audience: "technical" });
    expect(source.value?.markdown).toContain("Technical review");
    expect(source.value?.markdown).not.toContain(note);
    expect((await use(agent.api, "debrief_outline", { engagement: review })).error).toBeTruthy();
    expect((await use(agent.api, "debrief_outline", { engagement: ids["PT-26-014"] })).error).toBeTruthy();
    await change(false);
    const tools = (await rpc<{ tools: { name: string }[] }>(agent.api, "tools/list")).tools;
    expect(tools.some(t => t.name.startsWith("debrief_"))).toBe(false);
    expect([...remote]).toEqual([]);
  } finally {
    await admin.delete("/api/agents/tokens/" + agent.tokenId);
    await agent.api.dispose();
    if (prior) await change(!!prior.agentTools);
    else await remove(admin, "debrief");
    await admin.dispose();
  }
});
