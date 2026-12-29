import type { APIRequestContext, Page } from "@playwright/test";
import { expect, isMobile, test } from "./fixtures";
import { apiAs, engagementIds } from "./helpers";

// Evidence is changed where it stands, and a pasted request loses its cookies and the
// headers nobody needs. The CVSS calculator lights only what somebody chose.

const REQUEST = [
  "POST /api/v3/auth/reset HTTP/1.1",
  "Host: api.nordlys.example",
  "User-Agent: Mozilla/5.0 (X11; Linux x86_64)",
  "Accept-Encoding: gzip, deflate, br",
  "Cookie: session=abc123; tracking=1",
  "Authorization: Bearer <customer A>",
  "Content-Type: application/json",
  "",
  '{"user":"kari"}',
];
const STRIPPED = REQUEST.filter((l) => !/^(User-Agent|Accept-Encoding|Cookie)/.test(l)).join("\n");

let admin: APIRequestContext;
let base: string, finding: string;
const evidence = async () => ((await (await admin.get(`/api/findings/${finding}`)).json()) as { evidence: { kind: string; caption: string; request: string; response: string; body: string }[] }).evidence;

test.use({ permissions: ["clipboard-read", "clipboard-write"] });
test.beforeEach(async ({ playwright, baseURL }) => {
  admin = await apiAs(playwright, baseURL!, "admin");
  base = `/engagements/${(await engagementIds(admin))["PT-26-016"]}/findings`;
  const made = await admin.post(`/api${base}`, { data: { title: `Evidence where it stands ${Date.now()}`, severity: "medium" } });
  expect(made.ok(), await made.text()).toBe(true);
  finding = ((await made.json()) as { id: string }).id;
});
test.afterEach(async () => {
  await admin.delete(`/api/findings/${finding}`);
  await admin.dispose();
});

async function paste(page: Page, text: string) {
  await page.evaluate((t) => navigator.clipboard.writeText(t), text);
  await page.keyboard.press("ControlOrMeta+v");
}

test("a request is changed in its place, without a menu or a dialog", async ({ page }) => {
  await admin.post(`/api/findings/${finding}/evidence`, { data: { kind: "http", caption: "A reset", request: "GET /old HTTP/1.1\nHost: a.example", response: "HTTP/1.1 200 OK" } });
  await page.goto(`${base}/${finding}`);
  const region = page.getByRole("region", { name: "Evidence" });

  const response = region.getByRole("textbox", { name: "Response" });
  await response.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("\nServer: old  ");
  await expect(region.getByRole("status").filter({ hasText: "Saved" })).toHaveCount(0);
  await region.getByRole("textbox", { name: "Caption" }).click();
  await expect.poll(async () => (await evidence())[0]!.response).toBe("HTTP/1.1 200 OK\nServer: old");

  // Enter is done, Escape takes it back.
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("The token never expires");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await evidence())[0]!.caption).toBe("The token never expires");
  await region.getByRole("textbox", { name: "Caption" }).click();
  await page.keyboard.type(" no");
  await page.keyboard.press("Escape");
  await expect(region.getByRole("textbox", { name: "Caption" })).toHaveValue("The token never expires");
  expect((await evidence())[0]!.caption).toBe("The token never expires");

  // The letters somebody types lie exactly on the coloured ones.
  const [under, over] = await region.locator(".proof-text").first().evaluate((el) => [...el.children].map((c) => { const { x, y, width, height } = c.getBoundingClientRect(); return [x, y, width, height].map(Math.round); }));
  expect(over).toEqual(under);
});

test("what somebody saw goes in as plain text, and is changed in its place", async ({ page }) => {
  await page.goto(`${base}/${finding}`);
  const region = page.getByRole("region", { name: "Evidence" });
  await region.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("menuitem", { name: "Plain text" }).click();
  await region.getByRole("textbox", { name: "Text", exact: true }).fill("The refund had left.\n\n  Nobody was told.");
  await region.getByRole("button", { name: "Add evidence" }).click();
  await expect.poll(async () => (await evidence()).map(({ kind, body }) => ({ kind, body }))).toEqual([{ kind: "note", body: "The refund had left.\n\n  Nobody was told." }]);

  // The form has the same field, until it is gone.
  await expect(region.getByRole("button", { name: "Add evidence" })).toHaveCount(0);
  const text = region.getByRole("textbox", { name: "Text", exact: true });
  await text.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" Not even the shop.");
  await region.getByRole("textbox", { name: "Caption" }).click();
  await expect.poll(async () => (await evidence())[0]!.body).toBe("The refund had left.\n\n  Nobody was told. Not even the shop.");

  const empty = await admin.post(`/api/findings/${finding}/evidence`, { data: { kind: "note", body: "  " } });
  expect(empty.status()).toBe(400);
  expect(await empty.text()).toContain("Write the text first.");
});

test("one press adds the evidence, right after the last letter", async ({ page }) => {
  await page.goto(`${base}/${finding}`);
  const region = page.getByRole("region", { name: "Evidence" });
  await region.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("menuitem", { name: "HTTP request and response" }).click();
  await region.getByRole("textbox", { name: "Request" }).fill("GET /refunds/77 HTTP/1.1\nHost: a.example");
  await region.getByRole("textbox", { name: "Response" }).click();
  await page.keyboard.insertText("HTTP/1.1 200 OK\nContent-Type: application/json\n\n{}");
  // The field loses the cursor when the finger is down. If the button moves then, the finger comes up somewhere else.
  await region.getByRole("button", { name: "Add evidence" }).click({ delay: 100 });
  await expect.poll(async () => (await evidence()).map((e) => e.request.split("\n")[0])).toEqual(["GET /refunds/77 HTTP/1.1"]);
});

test("a pasted request loses its cookies and spare headers, and gets them back", async ({ page }) => {
  await admin.post(`/api/findings/${finding}/evidence`, { data: { kind: "http", request: "GET /old HTTP/1.1\nHost: a.example" } });
  await page.goto(`${base}/${finding}`);
  const region = page.getByRole("region", { name: "Evidence" });
  const request = region.getByRole("textbox", { name: "Request" });
  // What is sent has nothing of the cookie in it.
  const sent: string[] = [];
  page.on("request", (r) => r.method() === "PATCH" && sent.push(r.postData() ?? ""));

  await request.click();
  await page.keyboard.press("ControlOrMeta+a");
  await paste(page, REQUEST.join("\n"));
  await expect(request).toHaveValue(STRIPPED);
  await expect(region.getByText("Removed Cookie, User-Agent and Accept-Encoding.")).toBeVisible();
  await region.getByRole("textbox", { name: "Caption" }).click();
  await expect.poll(async () => (await evidence())[0]!.request).toBe(STRIPPED);
  expect(sent.join()).not.toContain("abc123");

  await region.getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await evidence())[0]!.request).toBe(REQUEST.join("\n"));
  await region.getByRole("button", { name: "Remove cookies and extra headers" }).click();
  await expect.poll(async () => (await evidence())[0]!.request).toBe(STRIPPED);

  // A line pasted into it is there for a reason.
  await request.click();
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.press("End");
  await paste(page, "\nCookie: admin=1");
  await region.getByRole("textbox", { name: "Caption" }).click();
  await expect.poll(async () => (await evidence())[0]!.request).toContain("Cookie: admin=1");
});

test("new evidence keeps everything when that is asked for", async ({ page }) => {
  await page.goto(`${base}/${finding}`);
  const region = page.getByRole("region", { name: "Evidence" });
  await region.getByRole("button", { name: "Add" }).first().click();
  await page.getByRole("menuitem", { name: /HTTP/ }).click();
  const leave = region.getByRole("checkbox", { name: /Remove cookies/ });
  await expect(leave).toBeChecked();
  await leave.press("Space");
  await region.getByRole("textbox", { name: "Request" }).click();
  await paste(page, REQUEST.join("\n"));
  await expect(region.getByRole("textbox", { name: "Request" })).toHaveValue(REQUEST.join("\n"));
  await region.getByRole("button", { name: "Remove cookies and extra headers" }).click();
  await expect(region.getByRole("textbox", { name: "Request" })).toHaveValue(STRIPPED);
  await region.getByRole("button", { name: /^Add/ }).last().click();
  await expect.poll(async () => (await evidence())[0]?.request).toBe(STRIPPED);
  // It is remembered in this browser.
  await page.reload();
  await region.getByRole("button", { name: "Add" }).first().click();
  await page.getByRole("menuitem", { name: /HTTP/ }).click();
  await expect(leave).not.toBeChecked();
});

test("the CVSS calculator lights nothing that nobody chose", async ({ page }) => {
  test.skip(isMobile(page), "the same on phones");
  await admin.patch(`/api/findings/${finding}`, { data: { cvssVector: "CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:A/VC:H/VI:N/VA:N/SC:N/SI:N/SA:N" } });
  await page.goto(`${base}/${finding}`);
  await page.getByRole("button", { name: /CVSS/ }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("CVSS 3.1", { exact: true }).click();
  // 3.1 has other answers to this one, so it is open again.
  await expect(dialog.locator("code").first()).not.toContainText("UI:");
  const row = dialog.getByRole("radiogroup", { name: "User interaction" });
  await expect(row.getByRole("radio")).toHaveCount(2);
  await expect(row.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(row.locator("[data-state=checked]")).toHaveCount(0);
  await row.getByText("Required", { exact: true }).click();
  await expect(row.getByRole("radio", { checked: true })).toHaveCount(1);
  await expect(dialog.locator("code").first()).toContainText("UI:R");
});
