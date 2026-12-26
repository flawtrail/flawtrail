import { randomBytes } from "node:crypto";
import type { APIRequestContext, APIResponse, Page } from "@playwright/test";
import { hashPassword, prisma } from "@flawtrail/db";
import { test, expect } from "./fixtures";
import { apiAs } from "./helpers";
import { seedAdmin, storageFor } from "./env";
import { SoftPasskey, type Tamper } from "./soft-authenticator";

// Passkeys, with Chrome's virtual authenticator in the browser and a software
// one (soft-authenticator.ts) for the attacks. Works on people of its own and
// removes them afterwards.
test.use({ storageState: { cookies: [], origins: [] } });
test.skip(({ isMobile }) => isMobile, "runs on desktop only");

interface Person {
  id: string;
  email: string;
  password: string;
}
const people: string[] = [];
const contexts: APIRequestContext[] = [];
const challenges: string[] = [];

test.beforeAll(() => {
  seedAdmin(); // loads .env, so the database address is known
});

test.afterEach(async () => {
  for (const c of contexts.splice(0)) await c.dispose();
  const ids = people.splice(0);
  const passkeys = await prisma.passkey.findMany({ where: { userId: { in: ids } }, select: { id: true } });
  await prisma.activityEvent.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: [...ids, ...passkeys.map((p) => p.id)] } }] } });
  await prisma.passkeyChallenge.deleteMany({ where: { OR: [{ userId: { in: ids } }, { challenge: { in: challenges.splice(0) } }] } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
});

/** A refused key the server doesn't know is logged without a person, so the clean-up by person would miss it. */
async function expectUnownedFailure(since: Date) {
  const event = await prisma.activityEvent.findFirstOrThrow({ where: { action: "sign_in_failed", actorId: null, createdAt: { gte: since } }, orderBy: { createdAt: "asc" } });
  expect(event.metadata).toMatchObject({ method: "passkey" });
  await prisma.activityEvent.delete({ where: { id: event.id } });
}

async function newPerson(data: { password?: false; kind?: string } = {}): Promise<Person> {
  const password = randomBytes(18).toString("base64url");
  const role = await prisma.role.findUniqueOrThrow({ where: { key: "viewer" } });
  const user = await prisma.user.create({
    data: {
      email: `passkey-${randomBytes(6).toString("hex")}@e2e.example`,
      name: "Passkey Test",
      roleId: role.id,
      kind: data.kind ?? "human",
      passwordHash: data.password === false ? null : await hashPassword(password),
    },
  });
  people.push(user.id);
  return { id: user.id, email: user.email, password };
}

test.describe("the setting", () => {
  test.use({ storageState: storageFor("admin") });
  test("an administrator turns passkeys off and on again", async ({ page }) => {
    await page.goto("/settings/sign-in");
    const toggle = page.getByRole("checkbox", { name: "Allow passkeys" });
    await expect(toggle).toBeChecked();
    try {
      await toggle.press("Space");
      await expect.poll(async () => (await prisma.orgSettings.findUniqueOrThrow({ where: { id: "org" } })).passkeyLogin).toBe(false);
      await expect(toggle).not.toBeChecked();
      await toggle.press("Space");
      await expect.poll(async () => (await prisma.orgSettings.findUniqueOrThrow({ where: { id: "org" } })).passkeyLogin).toBe(true);
    } finally {
      await prisma.orgSettings.update({ where: { id: "org" }, data: { passkeyLogin: true } });
    }
  });
});

test.describe("in the browser", () => {
  async function virtualAuthenticator(page: Page) {
    page.on("response", async (r) => {
      if (r.url().endsWith("/api/auth/passkey/options")) challenges.push(((await r.json().catch(() => null)) as { challenge: string } | null)?.challenge ?? "");
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });
  }

  /** The virtual authenticator answers the email field's suggestions by itself; turn those off to test the button. */
  async function withoutSuggestions(page: Page) {
    await page.addInitScript(() => {
      PublicKeyCredential.isConditionalMediationAvailable = async () => false;
      const real = PublicKeyCredential.getClientCapabilities?.bind(PublicKeyCredential);
      if (real) PublicKeyCredential.getClientCapabilities = async () => ({ ...(await real()), conditionalGet: false });
    });
  }

  async function signInWithPassword(page: Page, p: Person) {
    await page.goto("/login?next=/settings/account");
    await page.getByLabel("Email").fill(p.email);
    await page.getByLabel("Password").fill(p.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/settings\/account/);
  }

  async function addPasskey(page: Page, password: string) {
    await page.getByRole("button", { name: "Add a passkey" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Current password").fill(password);
    await dialog.getByRole("button", { name: "Continue" }).click();
  }

  test("add a passkey, sign in with it, rename and remove it", async ({ page }) => {
    await withoutSuggestions(page);
    await virtualAuthenticator(page);
    const p = await newPerson();
    await signInWithPassword(page, p);

    await addPasskey(page, "not-the-password");
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText("current password isn't right");
    await page.getByRole("dialog").getByLabel("Current password").fill(p.password);
    await page.getByRole("dialog").getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("not used yet")).toBeVisible();
    expect(await prisma.passkey.count({ where: { userId: p.id } })).toBe(1);

    // The same device can't be added twice.
    await addPasskey(page, p.password);
    await expect(page.getByRole("dialog").getByRole("alert")).toContainText("already has a passkey");
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

    await page.context().clearCookies();
    await page.goto("/login?next=/settings/account");
    await page.getByRole("button", { name: "Sign in with a passkey" }).click();
    await expect(page).toHaveURL(/\/settings\/account/);
    await expect(page.getByText(/^Passkey, active/)).toBeVisible();
    await expect(page.getByText(/last used/)).toBeVisible();

    await page.getByRole("button", { name: /^Rename / }).click();
    await page.getByRole("dialog").getByLabel("Name").fill("Work laptop");
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Work laptop")).toBeVisible();

    await page.getByRole("button", { name: "Remove Work laptop" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
    await expect(page.getByText("Work laptop")).toHaveCount(0);

    // The device still has it, but it no longer opens the account.
    await page.context().clearCookies();
    await page.goto("/login");
    const before = new Date();
    await page.getByRole("button", { name: "Sign in with a passkey" }).click();
    await expect(page.getByRole("alert")).toContainText("That passkey didn't work");
    await expect(page).toHaveURL(/\/login/);
    await expectUnownedFailure(before);

    const log = await prisma.activityEvent.findMany({ where: { actorId: p.id }, orderBy: { createdAt: "asc" }, select: { action: true, metadata: true } });
    expect(log.map((e) => e.action)).toEqual(["signed_in", "added_passkey", "signed_in", "updated_profile", "removed_passkey"]);
    expect(log[2]!.metadata).toMatchObject({ method: "passkey" });
  });

  test("the sign-in page without passwords still has the passkey button", async ({ page }) => {
    await withoutSuggestions(page);
    await virtualAuthenticator(page);
    const p = await newPerson();
    await signInWithPassword(page, p);
    await addPasskey(page, p.password);
    await expect(page.getByText("not used yet")).toBeVisible();
    // Only the page is told that passwords are off: the setting is everyone's.
    // Signing out brings up the sign-in page without a server render.
    await page.route("**/api/auth/providers", async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), password: false } });
    });
    await page.getByRole("button", { name: /Passkey Test/ }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByLabel("Password")).toHaveCount(0);
    await page.getByRole("button", { name: "Sign in with a passkey" }).click();
    await expect(page).not.toHaveURL(/\/login/);
    await page.goto("/settings/account");
    await expect(page.getByText(/^Passkey, active/)).toBeVisible();
  });

  test("the email field offers the passkey", async ({ page }) => {
    await virtualAuthenticator(page);
    const p = await newPerson();
    await signInWithPassword(page, p);
    await addPasskey(page, p.password);
    await expect(page.getByText("not used yet")).toBeVisible();
    await page.context().clearCookies();
    // The virtual authenticator picks the suggestion as soon as it is there.
    await page.goto("/login?next=/settings/account");
    await expect(page).toHaveURL(/\/settings\/account/);
    await expect(page.getByText(/^Passkey, active/)).toBeVisible();
  });
});

test.describe("attacks", () => {
  test("turned off by an administrator, passkeys neither sign in nor get added", async ({ page, playwright, baseURL }) => {
    const p = await newPerson();
    const { passkeyId } = await withPasskey(p);
    const admin = await apiAs(playwright, baseURL!, "admin");
    contexts.push(admin);
    const allow = (on: boolean) => admin.patch("/api/settings", { data: { passkeyLogin: on } });
    const guest = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { origin: baseURL! } });
    contexts.push(guest);
    try {
      expect((await allow(false)).status()).toBe(200);
      expect(((await (await guest.get("/api/auth/providers")).json()) as { passkeys: boolean }).passkeys).toBe(false);
      expect((await guest.post("/api/auth/passkey/options")).status()).toBe(403);
      expect((await guest.post("/api/auth/passkey/verify", { data: {} })).status()).toBe(403);
      expect((await guest.post("/api/auth/login", { data: { email: p.email, password: p.password } })).ok()).toBe(true);
      expect((await guest.post("/api/account/passkeys/options", { data: { password: p.password } })).status()).toBe(403);
      await page.goto("/login");
      await expect(page.getByLabel("Password")).toBeVisible();
      await expect(page.getByRole("button", { name: "Sign in with a passkey" })).toHaveCount(0);
      // It is kept, and can be removed.
      expect(await prisma.passkey.count({ where: { userId: p.id } })).toBe(1);
      expect((await guest.delete(`/api/account/passkeys/${passkeyId}`)).status()).toBe(200);
    } finally {
      expect((await allow(true)).status()).toBe(200);
    }
    expect((await guest.post("/api/auth/passkey/options")).status()).toBe(200);
  });

  let baseURL: string;
  let browser: () => Promise<APIRequestContext>;
  test.beforeEach(({ playwright, baseURL: url }) => {
    baseURL = url!;
    browser = async () => {
      const c = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } });
      contexts.push(c);
      return c;
    };
  });

  async function signedIn(p: Person) {
    const api = await browser();
    expect((await api.post("/api/auth/login", { data: { email: p.email, password: p.password } })).status()).toBe(200);
    return api;
  }
  async function challengeOf(r: APIResponse | Promise<APIResponse>): Promise<string> {
    const res = await r;
    expect(res.status()).toBe(200);
    const { challenge } = (await res.json()) as { challenge: string };
    challenges.push(challenge);
    return challenge;
  }
  const site = () => ({ rpId: new URL(baseURL).hostname, origin: new URL(baseURL).origin });
  const addOptions = (api: APIRequestContext, p: Person) => challengeOf(api.post("/api/account/passkeys/options", { data: { password: p.password } }));
  const signInOptions = (api: APIRequestContext) => challengeOf(api.post("/api/auth/passkey/options"));
  const verify = (api: APIRequestContext, data: unknown) => api.post("/api/auth/passkey/verify", { data });

  async function withPasskey(p: Person, t: Tamper = {}) {
    const api = await signedIn(p);
    const passkey = new SoftPasskey(site(), p.id);
    const res = await api.post("/api/account/passkeys", { data: { name: "Soft", response: passkey.register(await addOptions(api, p), t) } });
    expect(res.status()).toBe(200);
    return { api, passkey, passkeyId: ((await res.json()) as { id: string }).id };
  }
  const isSignedIn = async (api: APIRequestContext) => !!((await (await api.get("/api/auth/me")).json()) as { user: unknown }).user;

  test("signing in: only the right answer, once, from the browser that asked", async () => {
    const p = await newPerson();
    const { passkey } = await withPasskey(p);

    const good = await browser();
    const answer = passkey.signIn(await signInOptions(good));
    const cookies = await good.storageState();
    expect((await verify(good, answer)).status()).toBe(200);
    expect(await isSignedIn(good)).toBe(true);
    expect((await verify(good, answer)).status(), "replayed").toBe(401);

    // Replayed with the cookie put back, and raced: one request wins.
    const id = cookies.cookies.find((c) => c.name === "flawtrail-passkey")!;
    expect(id).toMatchObject({ httpOnly: true, sameSite: "Strict" });
    const thief = await browser();
    expect((await thief.post("/api/auth/passkey/verify", { data: answer, headers: { cookie: `flawtrail-passkey=${id.value}` } })).status(), "replayed with its cookie").toBe(401);
    const racer = await browser();
    const raced = passkey.signIn(await signInOptions(racer));
    const codes = await Promise.all(Array.from({ length: 6 }, () => verify(racer, raced).then((r) => r.status())));
    expect(codes.filter((c) => c === 200), "raced").toHaveLength(1);

    // Answered in another browser, with or without a challenge of its own.
    const victim = await browser();
    const stolen = passkey.signIn(await signInOptions(victim));
    const attacker = await browser();
    expect((await verify(attacker, stolen)).status(), "no challenge").toBe(401);
    await signInOptions(attacker);
    expect((await verify(attacker, stolen)).status(), "another browser's challenge").toBe(401);

    for (const [what, t] of Object.entries<Tamper>({ "wrong origin": { origin: "https://evil.example" }, "wrong site": { rpId: "evil.example" }, "no user check": { userVerified: false }, "someone else": { userId: "someone" } })) {
      const api = await browser();
      const res = await verify(api, passkey.signIn(await signInOptions(api), t));
      expect(res.status(), what).toBe(401);
      expect(await isSignedIn(api), what).toBe(false);
    }

    // A key the server doesn't know reads the same as a refused one.
    const unknown = await browser();
    const before = new Date();
    const strange = await verify(unknown, new SoftPasskey(site(), p.id).signIn(await signInOptions(unknown)));
    expect(strange.status()).toBe(401);
    expect(((await strange.json()) as { statusMessage: string }).statusMessage).toBe("That passkey didn't work. Try again, or sign in another way.");
    await expectUnownedFailure(before);
  });

  test("an expired challenge is refused", async () => {
    const p = await newPerson();
    const { passkey } = await withPasskey(p);
    const api = await browser();
    const challenge = await signInOptions(api);
    await prisma.passkeyChallenge.updateMany({ where: { challenge }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await verify(api, passkey.signIn(challenge))).status()).toBe(401);
    expect(await prisma.passkeyChallenge.count({ where: { challenge } })).toBe(0);
  });

  test("a challenge works only for what and whom it was made", async () => {
    const [ada, eve] = [await newPerson(), await newPerson()];
    const { api, passkey } = await withPasskey(ada);

    // Made for adding, used for signing in, and the other way round.
    expect((await verify(api, passkey.signIn(await addOptions(api, ada)))).status()).toBe(401);
    const extra = new SoftPasskey(site(), ada.id);
    expect((await api.post("/api/account/passkeys", { data: { response: extra.register(await signInOptions(api)) } })).status()).toBe(400);

    // Ada's challenge, answered from Eve's account in the same browser.
    const forAda = extra.register(await addOptions(api, ada));
    expect((await api.post("/api/auth/login", { data: { email: eve.email, password: eve.password } })).status()).toBe(200);
    expect((await api.post("/api/account/passkeys", { data: { response: forAda } })).status()).toBe(400);
    expect(await prisma.passkey.count({ where: { userId: { in: [ada.id, eve.id] } } })).toBe(1);
  });

  test("a new passkey must come from this site and check the person", async () => {
    const p = await newPerson();
    const api = await signedIn(p);
    for (const t of [{ origin: "https://evil.example" }, { rpId: "evil.example" }, { userVerified: false }] satisfies Tamper[]) {
      const response = new SoftPasskey(site(), p.id).register(await addOptions(api, p), t);
      expect((await api.post("/api/account/passkeys", { data: { response } })).status()).toBe(400);
    }
    const anonymous = await browser();
    expect((await anonymous.post("/api/account/passkeys/options", { data: {} })).status()).toBe(401);
    expect(await prisma.passkey.count({ where: { userId: p.id } })).toBe(0);
  });

  test("a counter that went back is refused", async () => {
    const p = await newPerson();
    const { passkey } = await withPasskey(p, { counter: 5 });
    const codes: number[] = [];
    for (const counter of [6, 6, 3, 0, 7]) {
      const api = await browser();
      codes.push((await verify(api, passkey.signIn(await signInOptions(api), { counter }))).status());
    }
    expect(codes).toEqual([200, 401, 401, 401, 200]);
  });

  test("deactivated people and agents can't sign in", async () => {
    const p = await newPerson();
    const { api: open, passkey } = await withPasskey(p);
    for (const [data, status] of [[{ isActive: false }, 401], [{ isActive: true, kind: "agent" }, 401], [{ kind: "human" }, 200]] as const) {
      await prisma.user.update({ where: { id: p.id }, data });
      const api = await browser();
      expect((await verify(api, passkey.signIn(await signInOptions(api)))).status()).toBe(status);
      if (status === 401) expect(await isSignedIn(open)).toBe(false);
    }
  });

  test("nobody touches someone else's passkeys", async ({ playwright }) => {
    const [ada, eve] = [await newPerson(), await newPerson()];
    const { api: adaApi, passkeyId, passkey } = await withPasskey(ada);
    const api = await signedIn(eve);
    expect((await api.delete(`/api/account/passkeys/${passkeyId}`)).status()).toBe(404);
    expect((await api.patch(`/api/account/passkeys/${passkeyId}`, { data: { name: "Mine" } })).status()).toBe(404);
    expect((await api.delete(`/api/users/${ada.id}/passkeys`)).status()).toBe(403);
    // Nor registers a key that is already Ada's.
    expect((await api.post("/api/account/passkeys", { data: { response: passkey.register(await addOptions(api, eve)) } })).status()).toBe(409);
    expect(await prisma.passkey.findUnique({ where: { id: passkeyId } })).toMatchObject({ userId: ada.id, name: "Soft" });

    // An administrator may, and it signs the person out.
    const admin = await apiAs(playwright, baseURL, "admin");
    contexts.push(admin);
    const res = await admin.delete(`/api/users/${ada.id}/passkeys`);
    expect(await res.json()).toEqual({ removed: 1, sessionsEnded: 1 });
    expect(await isSignedIn(adaApi)).toBe(false);
  });

  test("an open session alone can't add a way to sign in, and the last one stays", async () => {
    const p = await newPerson();
    const { api, passkeyId } = await withPasskey(p);
    expect((await api.post("/api/account/passkeys/options", { data: {} })).status(), "no password").toBe(400);

    // Without a password, only a recent sign-in counts.
    await prisma.user.update({ where: { id: p.id }, data: { passwordHash: null } });
    expect((await api.delete(`/api/account/passkeys/${passkeyId}`)).status(), "the only way in").toBe(409);
    expect((await api.post("/api/account/passkeys/options", { data: {} })).status()).toBe(200);
    await prisma.userSession.updateMany({ where: { userId: p.id }, data: { authenticatedAt: new Date(Date.now() - 11 * 60_000) } });
    expect((await api.post("/api/account/passkeys/options", { data: {} })).status(), "signed in a while ago").toBe(403);
    expect((await api.post("/api/account/password", { data: { next: p.password } })).status(), "a first password has the same rule").toBe(403);
  });

  test("a person can't collect passkeys without end", async () => {
    const p = await newPerson();
    const { api } = await withPasskey(p);
    // One challenge outstanding while the last places fill up.
    const late = new SoftPasskey(site(), p.id).register(await addOptions(api, p));
    await prisma.passkey.createMany({ data: Array.from({ length: 9 }, (_, i) => ({ userId: p.id, credentialId: `${p.id}-${i}`, publicKey: Buffer.from([0]), name: `Key ${i}` })) });
    expect((await api.post("/api/account/passkeys", { data: { response: late } })).status()).toBe(409);
    expect((await api.post("/api/account/passkeys/options", { data: { password: p.password } })).status()).toBe(409);
  });
});
