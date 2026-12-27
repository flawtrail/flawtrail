import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { APIRequestContext, Page } from "@playwright/test";
import { gitServer, type GitServer } from "../test/git-server";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { apiAs } from "./helpers";
import { installFile, pluginFile, remove } from "./plugin-helpers";

// Where plugins come from, and what people see of them before and after they
// install one: the README with its pictures, the server's folder and
// untrusted repositories.
//
// Flawtrail has to be allowed to reach the repository made here:
// PLUGIN_ALLOWED_HOSTS=localhost:3067. The folder test needs PLUGIN_FOLDER.

const REPOSITORIES = 3067;
let admin: APIRequestContext;
let git: GitServer;
let rules: { files: boolean; repositories: boolean };
const setRules = async (data: Partial<typeof rules>) => expect((await admin.patch("/api/plugins/policy", { data })).ok()).toBe(true);
const list = async () => (await admin.get("/api/plugins")).json();
async function forgetRepositories() {
  for (const r of (await list()).repositories) if (r.url.includes(`:${REPOSITORIES}/`)) await admin.delete(`/api/plugins/repositories/${r.id}`);
}

test.beforeAll(async ({ playwright }) => {
  admin = await apiAs(playwright, test.info().project.use.baseURL!, "admin");
  git = await gitServer(REPOSITORIES);
  const { policy } = await list();
  rules = { files: policy.files, repositories: policy.repositories };
  await forgetRepositories();
});
test.afterAll(async () => {
  await forgetRepositories();
  await setRules(rules);
  await git.close();
  await admin.dispose();
});

const README = `# Tour

Shows **everything** a README can have. See [the docs](https://docs.example/tour).

## What leaves Flawtrail

| To | What | When |
|---|---|---|
| hooks.example.com | The number of the finding and its title, and nothing else | Someone presses the button |

![The panel on a finding](./screenshots/panel.png "The panel on a finding")

![Not included](https://pictures.example/remote.png)

\`\`\`
README.md                                 the engagement, its scope and team, and a table of findings
evidence/PT-26-014-F01-evidence-2.png     screenshots and files
\`\`\`
`;
const tour = async (page: Page, version = "1.0.0") => {
  await page.goto("/settings/plugins");
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: 400, height: 300 } });
  return pluginFile({ id: "e2e-tour", name: "Tour", version, permissions: ["read:findings"], hosts: ["hooks.example.com"] }, "{}", {}, { readme: README, images: { "screenshots/panel.png": png } });
};

test("the page of a plugin has room for its README, with pictures", async ({ page, isMobile }) => {
  await remove(admin, "e2e-tour");
  await setRules({ files: true });
  const asked: string[] = [];
  page.on("request", (r) => asked.push(new URL(r.url()).host));
  try {
    await installFile(admin, await tour(page));
    await page.goto("/settings/plugins/e2e-tour");
    await expect(page.getByRole("heading", { name: "What leaves Flawtrail", level: 3 })).toBeVisible();
    await expect(page.getByRole("link", { name: "the docs" })).toHaveAttribute("href", "https://docs.example/tour");
    await expect(page.getByRole("columnheader", { name: "When" })).toBeVisible();
    await expect(page.getByText("[Picture that isn't in the plugin: Not included]")).toBeVisible();

    const picture = page.getByRole("img", { name: "The panel on a finding" });
    await picture.scrollIntoViewIfNeeded();
    await expect.poll(() => picture.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(300);
    await page.getByRole("button", { name: "Enlarge: The panel on a finding" }).click();
    await expect(page.getByRole("dialog", { name: "The panel on a finding" }).getByRole("img")).toBeVisible();
    await page.keyboard.press("Escape");

    await expectNoHorizontalOverflow(page);
    if (!isMobile) {
      // The complaint this page was changed for: a file list that had to be scrolled.
      const code = page.locator("pre");
      expect(await code.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    }
    expect(asked.filter((h) => h.endsWith(".example"))).toEqual([]);

    const { versions } = await (await admin.get("/api/plugins/e2e-tour")).json();
    const address = `/api/plugins/e2e-tour/versions/${versions[0].id}/images`;
    const served = await admin.get(`${address}/screenshots/panel.png`);
    expect(served.headers()).toMatchObject({ "content-type": "image/png", "content-security-policy": "default-src 'none'; sandbox" });
    expect((await admin.get(`${address}/screenshots/other.png`)).status()).toBe(404);
    expect((await admin.get(`${address}/constructor`)).status()).toBe(404);
  } finally {
    await remove(admin, "e2e-tour");
  }
});

test("a plugin from the server's folder", async ({ page }) => {
  const folder = process.env.PLUGIN_FOLDER;
  test.skip(!folder, "PLUGIN_FOLDER isn't set");
  const mine = join(folder!, "e2e");
  await remove(admin, "e2e-tour");
  await setRules({ files: false });
  await mkdir(mine, { recursive: true });
  try {
    await writeFile(join(mine, "tour.flawtrail-plugin.json"), await tour(page));
    await writeFile(join(mine, "broken.flawtrail-plugin.json"), "{}");
    await page.goto("/settings/plugins?tab=sources");
    await expect(page.getByText(/1 plugin in/)).toBeVisible();
    await expect(page.getByText(/^e2e\/broken\.flawtrail-plugin\.json:/)).toBeVisible();
    await page.getByRole("button", { name: "allow your own plugins" }).click();
    await page.getByRole("dialog").getByText("Allow your own plugins", { exact: true }).click();
    await page.getByRole("button", { name: "Save rules" }).click();
    await page.getByRole("tab", { name: "Browse" }).click();
    await page.getByRole("button", { name: "Look at Tour" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(/comes from the folder on this server/)).toBeVisible();
    await expect.poll(() => dialog.getByRole("img", { name: "The panel on a finding" }).evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(300);
    await dialog.getByRole("button", { name: "Allow and install" }).click();
    await expect(page.getByText("Tour is installed")).toBeVisible();
    // Built again: offered as a change, although the number is the same.
    await writeFile(join(mine, "tour.flawtrail-plugin.json"), await tour(page, "1.0.0").then((t) => t.replace("For a test.", "For a better test.")));
    expect((await list()).installed.find((p: { id: string }) => p.id === "e2e-tour").update).toMatchObject({ version: "1.0.0", source: "folder" });
  } finally {
    await rm(mine, { recursive: true, force: true });
    await remove(admin, "e2e-tour");
  }
});

test("an untrusted repository says so at every step", async ({ page, isMobile }) => {
  test.skip(!process.env.PLUGIN_ALLOWED_HOSTS?.includes(`localhost:${REPOSITORIES}`), `The server has to be allowed to reach localhost:${REPOSITORIES} (PLUGIN_ALLOWED_HOSTS).`);
  await remove(admin, "e2e-tour");
  await setRules({ repositories: false });
  const url = `http://localhost:${REPOSITORIES}/tour`;
  const repository = `localhost:${REPOSITORIES}/tour`;
  git.commit("tour", { "plugins/tour.flawtrail-plugin.json": await tour(page), "jira.flawtrail-plugin.json": pluginFile({ id: "jira", name: "Jira", version: "99.0.0", publisher: "The Flawtrail project" }, "{}") });
  try {
    // Off until someone changes the rules, on the server too.
    expect((await admin.post("/api/plugins/repositories", { data: { url, untrusted: true } })).status()).toBe(403);
    await page.goto("/settings/plugins?tab=sources");
    await page.getByRole("button", { name: "Change the rules" }).click();
    await page.getByRole("dialog").getByText("Allow untrusted git repositories", { exact: true }).click();
    await expect(page.getByRole("region", { name: "This lets in plugins from people you may not know" })).toBeVisible();
    await page.getByRole("button", { name: "Save rules" }).click();

    await page.getByRole("button", { name: "Add repository" }).click();
    let dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("region", { name: "Nobody will check these plugins for you" })).toBeVisible();
    await dialog.getByRole("textbox", { name: "Address of the repository" }).fill(url);
    const add = dialog.getByRole("button", { name: "Add untrusted repository" });
    await expect(add).toBeDisabled();
    await dialog.getByText("I understand that this repository is untrusted").click();
    await add.click();
    await expect(page.getByRole("heading", { name: new RegExp(`${repository}.*Untrusted`) })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    expect((await admin.post("/api/plugins/repositories", { data: { url: `${url}2` } })).status()).toBeGreaterThanOrEqual(400);

    await page.getByRole("tab", { name: "Browse" }).click();
    const section = page.getByRole("region", { name: "Untrusted repositories" });
    await expect(section.getByText(`Untrusted, from ${repository}`)).toHaveCount(2);
    await expect(section.getByText("Says it's by The Flawtrail project")).toBeVisible();
    await expect(section.getByRole("button", { name: /Look at Jira/ })).toBeDisabled();
    await expectNoHorizontalOverflow(page);

    await section.getByRole("button", { name: /Look at Tour/ }).click();
    dialog = page.getByRole("dialog");
    const warning = dialog.getByRole("region", { name: "Untrusted: nobody checked this plugin" });
    await expect(warning).toContainText(repository);
    await expect(warning).toContainText("send it to hooks.example.com");
    const install = dialog.getByRole("button", { name: "Install untrusted plugin" });
    await expect(install).toBeDisabled();
    await warning.getByText(/I know who runs this repository/).click();
    await install.click();
    await expect(page.getByText("Tour is installed")).toBeVisible();

    const row = page.getByRole("row", { name: /Tour/ });
    await expect(row).toContainText(`untrusted, from ${repository}`);
    if (!isMobile) await expect(row.getByText("Untrusted", { exact: true })).toBeVisible();
    await row.click();
    await expect(page.getByRole("region", { name: "Untrusted: nobody checked this plugin" })).toContainText(repository);
    await expectNoHorizontalOverflow(page);

    // Without the tick, the server says no as well.
    const offer = (await list()).available.find((a: { id: string; repository: unknown }) => a.id === "e2e-tour" && a.repository);
    const choice = { source: "repository", repository: offer.repository.id, id: "e2e-tour", sha256: offer.versions[0].sha256 };
    const approved = { permissions: ["read:findings"], hosts: ["hooks.example.com"] };
    expect((await admin.post("/api/plugins", { data: { choice, approved } })).status()).toBe(409);
    expect((await admin.post("/api/plugins", { data: { choice, approved, untrusted: true } })).ok()).toBe(true);

    // A new version is offered after a look, and nothing changes by itself.
    git.commit("tour", { "plugins/tour.flawtrail-plugin.json": await tour(page, "1.1.0") });
    await page.goto("/settings/plugins?tab=sources");
    await page.getByRole("button", { name: "Check for new versions" }).click();
    await expect(page.getByText("1 plugin has a newer version")).toBeVisible();
    const now = (await list()).installed.find((p: { id: string }) => p.id === "e2e-tour");
    expect([now.version, now.update.version, now.repository, now.trust]).toEqual(["1.0.0", "1.1.0", url, "untrusted"]);

    await page.getByRole("button", { name: `Remove ${repository}` }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove repository" }).click();
    await expect(page.getByText("None added.")).toBeVisible();
    expect((await list()).installed.some((p: { id: string }) => p.id === "e2e-tour")).toBe(true);
  } finally {
    await forgetRepositories();
    await remove(admin, "e2e-tour");
  }
});

test("only administrators see or change where plugins come from", async ({ playwright }) => {
  const tester = await apiAs(playwright, test.info().project.use.baseURL!, "tester");
  try {
    expect((await tester.post("/api/plugins/repositories", { data: { url: "https://code.example/x", untrusted: true } })).status()).toBe(403);
    expect((await tester.post("/api/plugins/refresh")).status()).toBe(403);
    expect((await tester.delete("/api/plugins/repositories/x")).status()).toBe(403);
    expect((await tester.get("/api/plugins/x/versions/x/images/a.png")).status()).toBe(403);
  } finally {
    await tester.dispose();
  }
});
