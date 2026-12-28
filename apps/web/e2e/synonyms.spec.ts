import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { apiAs } from "./helpers";

// Search synonyms: a group makes one term find the others. Uses made-up
// words, so it never touches the groups an installation has.

const word = `zq${Date.now().toString(36)}`;

test.afterEach(async ({ playwright, baseURL }) => {
  const api = await apiAs(playwright, baseURL!, "admin");
  for (const g of (await (await api.get("/api/synonyms")).json()) as { id: string; terms: string[] }[]) {
    if (g.terms.some((t) => t.startsWith(word))) await api.delete(`/api/synonyms/${g.id}`);
  }
  await api.dispose();
});

test("a synonym finds what the other term finds", async ({ page, request, playwright, baseURL }) => {
  const find = async () => ((await (await request.get("/api/search", { params: { q: word } })).json()) as { findings: { title: string }[]; templates: { title: string }[] });
  expect((await find()).findings).toHaveLength(0);

  await page.goto("/library/synonyms");
  await page.getByRole("button", { name: "New group" }).click();
  await page.getByLabel("Terms with the same meaning").fill(`${word}\ndelivery note`);
  await page.getByRole("button", { name: "Add group" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: word })).toContainText("delivery note");
  await expectNoHorizontalOverflow(page);

  expect((await find()).findings.map((f) => f.title)).toContain("Stored cross-site scripting in the delivery note");
  const list = (await (await request.get("/api/findings", { params: { q: word } })).json()) as { items: { title: string }[] };
  expect(list.items.map((f) => f.title)).toContain("Stored cross-site scripting in the delivery note");

  // One term, one group; and only library managers change them.
  const again = await request.post("/api/synonyms", { data: { terms: [word, "something else"] }, headers: { origin: baseURL! } });
  expect(again.status()).toBe(409);
  const owner = await apiAs(playwright, baseURL!, "owner");
  expect((await owner.post("/api/synonyms", { data: { terms: ["aa", "bb"] } })).status()).toBe(403);
  expect((await owner.get("/api/synonyms")).status()).toBe(403);
  await owner.dispose();
});
