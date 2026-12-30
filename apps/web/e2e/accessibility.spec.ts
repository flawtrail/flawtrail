import { randomBytes } from "node:crypto";
import type { APIRequestContext, Page, PlaywrightWorkerArgs } from "@playwright/test";
import { expectUsable } from "./accessible";
import { seedAdmin, storageFor } from "./env";
import { expect, isMobile, test } from "./fixtures";
import { apiAs, engagementIds, pagesBut, seededIn } from "./helpers";

// WCAG 2.2 A and AA over every page, for everybody who sees another one, and over what opens
// on them. Each page is a test of its own, so that machines can share them.
test.describe.configure({ mode: "parallel" });

/** Its data has all severities, and somebody has written in every part of it. */
const ENGAGEMENT = "PT-26-014";
let address: ((path: string) => string) | undefined;
async function open(page: Page, playwright: PlaywrightWorkerArgs["playwright"], path: string) {
  if (!address) {
    const admin = await apiAs(playwright, test.info().project.use.baseURL!, "admin");
    address = await seededIn(admin, (await engagementIds(admin))[ENGAGEMENT]!);
    await admin.dispose();
  }
  await show(page, address(path));
}
async function show(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeAttached();
  await expect(page).not.toHaveTitle(/^Page not found/);
  // What is still loading isn't looked at.
  await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
}

/** Signed out, or the frame around others: below. A plugin's own page belongs to the plugin, and the printed report has no app around it. */
const LEFT_OUT = /^(login|new-password|second-step|oauth|shared|print|settings\.vue$|plugins|settings\/plugins\/\[id\]|engagements\/\[id\]\.vue$|engagements\/\[id\]\/plugins)/;

for (const path of pagesBut(LEFT_OUT)) {
  test(`everybody can use ${path}`, async ({ page, playwright }) => {
    await open(page, playwright, path);
    await expectUsable(page, path);
  });
}

// ── What opens on them ──

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).first();
const E = "/engagements/[id]";
const F = `${E}/findings/[fid]`;
const states: [what: string, path: string, open: (page: Page) => Promise<unknown>][] = [
  ["the command palette", "/", async (page) => {
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox").fill("report");
    await expect(page.getByRole("option").first()).toBeVisible();
  }],
  ["the command palette without a match", "/", async (page) => {
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox").fill("qqqqqq");
  }],
  ["the dashboard while it is changed", "/", (page) => button(page, "Edit").click()],
  ["the keyboard shortcuts", "/", (page) => page.keyboard.press("?")],
  ["a new engagement", "/engagements", (page) => button(page, "New engagement").click()],
  ["a list without a match", "/engagements", (page) => page.getByRole("textbox", { name: "Search engagements" }).fill("qqqqqq")],
  ["a choice that is open", "/engagements", (page) => page.getByRole("combobox", { name: /type/i }).first().click()],
  ["a menu", E, (page) => button(page, "More actions").click()],
  ["a new finding", `${E}/findings`, (page) => button(page, /^New finding/).click()],
  ["the CVSS calculator", F, (page) => button(page, /^CVSS/).click()],
  ["a list to search in", F, async (page) => {
    await button(page, /^Weakness/).click();
    await page.getByRole("combobox", { name: /CWE/ }).fill("script");
  }],
  ["new evidence", F, (page) => page.getByRole("region", { name: "Evidence" }).getByRole("button", { name: "Add", exact: true }).click()],
  ["the versions of a finding", F, (page) => button(page, "Version history").click()],
  ["a new attack path", `${E}/paths`, (page) => button(page, "New path").click()],
  ["targets to paste", `${E}/scope`, (page) => button(page, "Paste a list").click()],
  ["a new customer", "/customers", (page) => button(page, "New customer").click()],
  ["a new system", "/systems", (page) => button(page, "New system").click()],
  ["a new person", "/settings/people", (page) => button(page, "Add person").click()],
  ["a new webhook", "/settings/webhooks", (page) => button(page, "New webhook").click()],
  ["a new agent", "/settings/agents", (page) => button(page, "New agent").click()],
  ["a new API key", "/settings/account", (page) => button(page, "New API key").click()],
  ["a new field", "/library/fields", (page) => button(page, /^New engagement field/).click()],
  ["the themes to add", "/settings/themes", (page) => page.getByRole("tab", { name: /^Browse/ }).click()],
  ["the components of themes", "/library/components", (page) => page.getByRole("tab", { name: /^From themes/ }).click()],
  ["a component beside the list", "/library/components?from=builtin", (page) => button(page, "Severity summary").click()],
  ["a new component", "/library/components", (page) => button(page, "New component").click()],
  ["a colour", "/settings/appearance", (page) => button(page, /^Custom/).click()],
  ["the plugins to install", "/settings/plugins", (page) => page.getByRole("tab", { name: "Browse" }).click()],
];
for (const [what, path, act] of states) {
  test(`everybody can use ${what}`, async ({ page, playwright }) => {
    await open(page, playwright, path);
    await act(page);
    await page.waitForTimeout(300);
    await expectUsable(page, what);
  });
}

test("everybody can use the report editor", async ({ page, playwright }) => {
  test.skip(isMobile(page), "The panels beside it need the room.");
  await open(page, playwright, `${E}/report`);
  const text = page.getByRole("textbox", { name: "Section text" }).first();
  await text.locator("p").first().selectText();
  await expect(page.getByRole("toolbar", { name: "Formatting" })).toBeVisible();
  await button(page, /^Comments/).click();
  await expectUsable(page, "text with a selection, and the comments");
});

// ── Everybody else. The pages that need more than a session are looked at in second-step, connected-apps and report-link. ──

const first = async (api: APIRequestContext, path: string) => {
  const { items } = (await (await api.get(path)).json()) as { items: { id: string }[] };
  return items[0]?.id;
};
/** Somebody at a customer, who has no session waiting. */
const CUSTOMER = "kari.vik@fjellnett.example";
for (const who of ["tester", "consultant", "owner", "customer"] as const) {
  test.describe(who, () => {
    test.use({ storageState: who === "customer" ? { cookies: [], origins: [] } : storageFor(who) });
    for (const path of ["/", "/engagements", "/engagements/[id]", "/findings", "/findings/[id]", "/systems", "/settings/account", ...(who === "tester" ? ["/engagements/[id]/settings"] : [])]) {
      test(`the ${who} can use ${path}`, async ({ page, baseURL }) => {
        test.skip(isMobile(page), "The same parts as in the pages above.");
        const api = page.request;
        if (who === "customer") expect((await api.post("/api/auth/login", { data: { email: CUSTOMER, password: seedAdmin().password }, headers: { origin: baseURL! } })).ok()).toBe(true);
        const id = path.includes("[id]") && (await first(api, path.startsWith("/f") ? "/api/findings" : "/api/engagements?status=all"));
        test.skip(id === undefined, "Nothing for them in the example data.");
        await show(page, path.replace("[id]", id || ""));
        await expectUsable(page, `${path} as the ${who}`);
      });
    }
  });
}

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("everybody can sign in", async ({ page }) => {
    await show(page, "/login");
    await expectUsable(page, "/login");
    await page.getByLabel("Email").fill("nobody@e2e.example");
    await page.getByLabel("Password").fill(randomBytes(9).toString("hex"));
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await expectUsable(page, "/login after a mistake");
  });

  test("everybody can use a page that isn't there, and a link that has ended", async ({ page }) => {
    await page.goto("/nowhere");
    await expectUsable(page, "a page that isn't there");
    await page.goto("/shared#nothing");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectUsable(page, "/shared");
  });
});
