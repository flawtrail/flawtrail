import { expect, test } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

// How reports break across pages: a finding's facts stay in one piece, and
// nothing runs past the bottom of its page.

test("finding details stay whole and inside the page", async ({ page, playwright, baseURL }, info) => {
  test.skip(info.project.name === "mobile", "Pages are the same size everywhere");
  const api = await apiAs(playwright, baseURL!, "admin");
  const ids = await engagementIds(api);
  await api.dispose();
  for (const code of ["PT-26-008", "PT-26-011", "PT-26-014"]) {
    await page.goto(`/print/${ids[code]}?drafts=1`);
    await page.waitForFunction(() => "__FLAWTRAIL_READY" in window);
    const layout = await page.locator(".sk-paged .sk-page").evaluateAll((pages) => ({
      // The table of the standard finding, or the head that the Flawtrail theme has instead.
      split: pages.flatMap((p) => [...p.querySelectorAll(":is(.sk-c-finding-meta, .fl-head)[data-split]")]).length,
      facts: pages.flatMap((p) => [...p.querySelectorAll(".sk-c-finding-meta, .fl-head")]).length,
      // How far the last block runs past the bottom edge, in pixels.
      over: pages.map((p) => {
        const flow = p.querySelector(".sk-page-body > .sk-prose");
        const last = flow?.lastElementChild;
        return last ? Math.round(last.getBoundingClientRect().bottom - flow!.parentElement!.getBoundingClientRect().bottom) : 0;
      }).filter((px) => px > 1),
    }));
    expect(layout, code).toMatchObject({ split: 0, over: [] });
    expect(layout.facts, code).toBeGreaterThan(0);
  }
});
