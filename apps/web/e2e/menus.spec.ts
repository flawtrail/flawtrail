import type { Page } from "@playwright/test";
import { test, expect, isMobile } from "./fixtures";
import { apiAs, goInApp } from "./helpers";
import { storageFor } from "./env";

// The menus show everyone only what they may open, and a page asks only for what its reader may have.

const links = (page: Page, name: string) =>
  page.getByRole("navigation", { name, exact: true }).getByRole("link").evaluateAll((all) => [...new Set(all.map((a) => a.getAttribute("href")!))].filter((to) => to.startsWith("/")));

for (const who of ["tester", "consultant", "owner"] as const) {
  test.describe(who, () => {
    test.use({ storageState: storageFor(who) });
    test("isn't led to a refusal", async ({ page, playwright, baseURL }) => {
      test.skip(isMobile(page), "The same menus, behind a button");
      test.setTimeout(120_000);
      const api = await apiAs(playwright, baseURL!, who);
      const { items } = (await (await api.get("/api/engagements?status=all")).json()) as { items: { id: string }[] };
      await api.dispose();

      let refused: string[] = [];
      page.on("response", (r) => r.status() >= 400 && refused.push(`${r.status()} ${new URL(r.url()).pathname}`));
      await page.goto("/");
      const places = await links(page, "Main");
      await page.goto("/settings/account");
      places.push(...(await links(page, "Settings")));
      for (const { id } of items.slice(0, 3)) {
        await page.goto(`/engagements/${id}`);
        places.push(...(await links(page, "Engagement")));
      }
      expect(places.length).toBeGreaterThan(8);
      expect(refused).toEqual([]);

      for (const to of new Set(places)) {
        refused = [];
        await goInApp(page, to);
        await page.waitForURL((u) => u.pathname + u.search === to, { timeout: 15_000 });
        await page.waitForTimeout(400);
        expect.soft(refused, `what ${to} asks for`).toEqual([]);
        await expect.soft(page.getByRole("heading", { level: 1 }).first(), to).not.toHaveText(/not found|have access|went wrong/i);
      }
    });
  });
}
