import { randomBytes } from "node:crypto";
import type { Page } from "@playwright/test";
import { hashPassword, prisma } from "@flawtrail/db";
import { seedAdmin } from "./env";
import { expect, expectNoHorizontalOverflow, test } from "./fixtures";
import { apiAs } from "./helpers";

// Flawtrail in another language: the sign-in page goes by the browser, everybody
// chooses their own, and the organisation has one for those who haven't. Works on
// people of its own and removes them afterwards.
test.use({ storageState: { cookies: [], origins: [] }, locale: "nb-NO" });

const people: string[] = [];
test.beforeAll(() => {
  seedAdmin(); // loads .env, so the database address is known
});
test.afterEach(async () => {
  const ids = people.splice(0);
  await prisma.activityEvent.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: ids } }] } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
});

async function newPerson() {
  const password = randomBytes(18).toString("base64url");
  const role = await prisma.role.findUniqueOrThrow({ where: { key: "pentester" } });
  const user = await prisma.user.create({ data: { email: `language-${randomBytes(6).toString("hex")}@e2e.example`, name: "Ola Nordmann", roleId: role.id, passwordHash: await hashPassword(password) } });
  people.push(user.id);
  return { email: user.email, password };
}
/** Another language means that the page is loaded again, so this waits until it answers to clicks. */
const language = (page: Page, code: string) => expect(page.locator(`html[lang="${code}"][data-hydrated]`)).toBeAttached();
const heading = (page: Page, name: string) => expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
async function signIn(page: Page, p: { email: string; password: string }) {
  await page.goto("/login?next=/settings/account");
  await page.getByLabel("E-post").fill(p.email);
  await page.getByLabel("Passord").fill(p.password);
  await page.getByRole("button", { name: "Logg inn", exact: true }).click();
}

test("somebody signs in in the language of their browser, and chooses Norwegian for the rest", async ({ page, isMobile }) => {
  const p = await newPerson();
  await signIn(page, { ...p, password: "something else" });
  await language(page, "nb");
  await expect(page.getByText("E-posten og passordet passer ikke til noen konto.")).toBeVisible();
  await expectNoHorizontalOverflow(page);

  // The organisation has English, and they haven't chosen yet.
  await signIn(page, p);
  await heading(page, "Your account");
  await language(page, "en");

  await page.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "Norsk bokmål" }).click();
  await page.getByRole("button", { name: "Save language" }).click();
  await heading(page, "Kontoen din");
  await language(page, "nb");
  await expectNoHorizontalOverflow(page);

  // It stays, on the way through the app and with the page loaded again. The fixture
  // fails on a page that says something else than the server drew.
  await page.goto("/");
  await expect(page).toHaveTitle(/^Hjem/);
  await expectNoHorizontalOverflow(page);
  if (!isMobile) {
    const menu = page.getByRole("navigation").first();
    await expect(menu.getByRole("link", { name: "Innstillinger" })).toBeVisible();
    await menu.getByRole("link", { name: "Innstillinger" }).click();
    await heading(page, "Kontoen din");
  }
  expect((await (await page.request.get("/api/account")).json()).locale).toBe("nb");
});

test("the organisation's language is for everybody who hasn't chosen one", async ({ page, playwright, baseURL }) => {
  const admin = await apiAs(playwright, baseURL!, "admin");
  const p = await newPerson();
  try {
    expect((await admin.patch("/api/settings", { data: { appLanguage: "nb" } })).ok()).toBe(true);
    await signIn(page, p);
    await heading(page, "Kontoen din");
    await expect(page.getByRole("combobox", { name: "Språk" })).toContainText("Som organisasjonen: Norsk bokmål");
  } finally {
    await admin.patch("/api/settings", { data: { appLanguage: "en" } });
    await admin.dispose();
  }
  await page.reload();
  await heading(page, "Your account");
});

test("only a language that is there can be chosen", async ({ page, baseURL, isMobile }) => {
  test.skip(isMobile, "Doesn't depend on the screen");
  const p = await newPerson();
  await signIn(page, p);
  await heading(page, "Your account");
  for (const locale of ["xx", "../en", "", 1]) expect((await page.request.patch("/api/account", { data: { locale }, headers: { origin: baseURL! } })).status(), String(locale)).toBe(400);
  const list = await (await page.request.get("/api/languages")).json();
  expect(list.languages.map((l: { code: string }) => l.code)).toEqual(expect.arrayContaining(["en", "nb"]));
});
