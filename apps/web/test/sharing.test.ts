import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma, PrismaClient } from "@flawtrail/db";
import { testDatabase } from "../../worker/test/database";

// How a report leaves: the password on its PDFs, and links for people without an
// account. The routes run as they are, against a real PostgreSQL in a database of its
// own, and are skipped without DATABASE_URL. What comes out is read by a second
// program (pdf.js), which doesn't share a line with the one that encrypts.

await testDatabase("_sharing_test");
const hasDb = !!process.env.TEST_DATABASE_URL;

type Caught = Error & { statusCode: number };
const refused = (o: { statusCode: number; statusMessage: string }) => Object.assign(new Error(o.statusMessage), o);
vi.stubGlobal("createError", refused);
vi.stubGlobal("defineEventHandler", <T>(fn: T) => fn);
vi.stubGlobal("setResponseHeader", () => {});

const utils = {
  ...(await import("../server/utils/admin")),
  ...(await import("../server/utils/access")),
  ...(await import("../server/utils/activity")),
  ...(await import("../server/utils/assets")),
  ...(await import("../server/utils/auth")),
  ...(await import("../server/utils/client-ip")),
  ...(await import("../server/utils/download")),
  ...(await import("../server/utils/jobs")),
  ...(await import("../server/utils/pdf-password")),
  ...(await import("../server/utils/rate-limit")),
  ...(await import("../server/utils/report-links")),
  ...(await import("../server/utils/validate")),
};
const { protectPdf } = utils;

/** A PDF as another program writes it: text, a link, a bookmark and a title. */
function samplePdf(words = "Invoices of other customers"): Buffer {
  const text = `BT /F1 18 Tf 72 700 Td (${words}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R /Outlines 6 0 R /Lang (en) >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> /Annots [8 0 R] >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Outlines /First 7 0 R /Last 7 0 R /Count 1 >>",
    "<< /Title (Executive summary) /Parent 6 0 R /Dest [3 0 R /Fit] >>",
    "<< /Type /Annot /Subtype /Link /Rect [72 690 300 720] /Border [0 0 0] /A << /S /URI /URI (https://owasp.example/idor) >> >>",
    "<< /Title (Customer portal) >>",
  ];
  let out = "%PDF-1.4\n";
  const at = objects.map((o, i) => {
    const start = out.length;
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return start;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 9 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

/** What pdf.js finds in it, or why it doesn't open. */
async function reading(file: Uint8Array, password?: string) {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(file), password, verbosity: 0 });
  try {
    const pdf = await task.promise;
    const page = await pdf.getPage(1);
    const [text, links, outline, meta] = await Promise.all([page.getTextContent(), page.getAnnotations(), pdf.getOutline(), pdf.getMetadata()]);
    return { text: text.items.map((i) => ("str" in i ? i.str : "")).join(""), links: links.map((l: { url?: string }) => l.url), bookmarks: outline?.map((o: { title: string }) => o.title), title: (meta.info as { Title?: string }).Title };
  } catch (e) {
    return { refused: (e as Error).name, why: (e as { code?: number }).code };
  } finally {
    await task.destroy();
  }
}
const WHOLE = { text: "Invoices of other customers", links: ["https://owasp.example/idor"], bookmarks: ["Executive summary"], title: "Customer portal" };
const ASKS = { refused: "PasswordException", why: 1 };
const WRONG = { refused: "PasswordException", why: 2 };

describe("a PDF with a password", () => {
  it("opens with it and not without, and nothing in it is lost", async () => {
    const original = samplePdf();
    expect(await reading(original)).toEqual(WHOLE);
    const locked = await protectPdf(original, "k7mq-3xwp-h9dt-v2ra");
    expect(await reading(locked)).toEqual(ASKS);
    expect(await reading(locked, "k7mq-3xwp-h9dt-v2rb")).toEqual(WRONG);
    expect(await reading(locked, "k7mq-3xwp-h9dt-v2ra")).toEqual(WHOLE);
    // AES-256 as in PDF 2.0, and nothing of the text, the title or the addresses to be read in the file.
    const raw = locked.toString("latin1");
    expect(raw).toMatch(/\/V 5\b/);
    expect(raw).toMatch(/\/R 6\b/);
    expect(raw).toContain("/AESV3");
    for (const word of ["Invoices", "Customer portal", "owasp", "Executive"]) expect(raw).not.toContain(word);
  });

  it("comes out in the order it was asked for, also after one that can't be read", async () => {
    const all = await Promise.allSettled([protectPdf(samplePdf("One"), "first-password-x"), protectPdf(Buffer.from("no PDF at all"), "second-password"), protectPdf(samplePdf("Three"), "third-password-x")]);
    expect(all.map((r) => r.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
    expect(await reading((all[2] as PromiseFulfilledResult<Buffer>).value, "third-password-x")).toMatchObject({ text: "Three" });
  });

  it("isn't made of one that has a password already", async () => {
    await expect(protectPdf(await protectPdf(samplePdf(), "first-password-x"), "second-password")).rejects.toThrow("already has a password");
  });

  it("gets one that is easy to read aloud and long enough", () => {
    const made = Array.from({ length: 200 }, utils.newPdfPassword);
    for (const p of made) expect(p).toMatch(/^[a-hjkmnp-z2-9]{4}(-[a-hjkmnp-z2-9]{4}){3}$/);
    expect(new Set(made).size).toBe(200);
  });
});

describe.skipIf(!hasDb)("who gets what", () => {
  interface Ev {
    who?: string;
    ip: string;
    params: Record<string, string>;
    body?: unknown;
    headers: Record<string, string>;
    out: Record<string, string>;
    method: string;
  }
  let prisma: PrismaClient;
  let uploads: string;
  const RUN = randomBytes(4).toString("hex");
  const pid = (who: string) => `share-${RUN}-${who}`;
  const E = `share-${RUN}-engagement`;
  const OTHER = `share-${RUN}-other`;
  const PEOPLE = {
    lead: { role: "delivers", team: "lead" },
    tester: { role: "tests", team: "tester" },
    leaving: { role: "delivers", team: "reviewer" },
    owner: { role: "owns" },
    contact: { role: "follows", customer: true },
    stranger: { role: "tests" },
    elsewhere: { role: "follows", customer: "other" },
  } as const;

  async function handler(file: string) {
    return (await import(/* @vite-ignore */ join(import.meta.dirname, `../server/api/${file}.ts`))).default as (e: Ev) => Promise<unknown>;
  }
  /** Somebody asks a route, and what they get: the answer, or how it was refused. */
  async function ask<T = Record<string, unknown>>(file: string, o: { who?: keyof typeof PEOPLE; id?: string; more?: Record<string, string>; body?: unknown; ip?: string; headers?: Record<string, string> } = {}): Promise<{ status: number; said: string; got: T; headers: Record<string, string> }> {
    const event: Ev = { who: o.who, ip: o.ip ?? "198.51.100.7", params: { id: o.id ?? E, ...o.more }, body: o.body, headers: o.headers ?? {}, out: {}, method: "POST" };
    try {
      return { status: 200, said: "", got: (await (await handler(file))(event)) as T, headers: event.out };
    } catch (e) {
      if (!(e as Caught).statusCode) throw e;
      return { status: (e as Caught).statusCode, said: (e as Error).message, got: undefined as T, headers: event.out };
    }
  }
  const org = (data: Prisma.OrgSettingsUpdateInput) => prisma.orgSettings.update({ where: { id: "org" }, data });
  const events = (action: string) => prisma.activityEvent.findMany({ where: { engagementId: E, action }, orderBy: { createdAt: "asc" } });

  beforeAll(async () => {
    uploads = process.env.UPLOADS_DIR = await mkdtemp(join(tmpdir(), "sharing-uploads-"));
    vi.stubEnv("SECRETS_KEY", randomBytes(32).toString("base64"));
    const db = await import("@flawtrail/db");
    prisma = db.getPrisma();
    const nitro = {
      ...utils,
      prisma,
      collabRooms: { changed: () => undefined },
      getRouterParam: (e: Ev, name: string) => e.params[name],
      readBody: async (e: Ev) => e.body,
      getQuery: () => ({}),
      getHeader: (e: Ev, name: string) => e.headers[name],
      getRequestIP: (e: Ev) => e.ip,
      setResponseHeaders: (e: Ev, h: Record<string, string>) => void Object.assign(e.out, h),
      sendNoContent: (e: Ev) => void (e.out.status = "304"),
      resolveSessionUser: async (e: Ev) => (e.who ? utils.accountOf(await prisma.user.findUniqueOrThrow({ where: { id: pid(e.who) }, select: utils.ACCOUNT })) : null),
      requireUser: async (e: Ev) => (e.who ? utils.accountOf(await prisma.user.findUniqueOrThrow({ where: { id: pid(e.who) }, select: utils.ACCOUNT })) : Promise.reject(refused({ statusCode: 401, statusMessage: "Sign in to continue." }))),
      printedEngagement: () => null,
      describeAgent: () => "Firefox",
    };
    for (const [name, value] of Object.entries(nitro)) vi.stubGlobal(name, value);

    await prisma.orgSettings.upsert({ where: { id: "org" }, update: {}, create: { id: "org" } });
    const roles = { delivers: ["findings.write", "findings.review", "reports.deliver", "reports.word"], tests: ["findings.write"], owns: ["remediation.manage"], follows: ["systems.view_all", "remediation.manage"] };
    await prisma.role.createMany({ data: Object.entries(roles).map(([key, permissions]) => ({ id: pid(key), key: pid(key), name: key, permissions })) });
    await prisma.customer.createMany({ data: ["mossgate", "brinefox"].map((c, i) => ({ id: pid(c), key: `${"MB"[i]}${RUN}`.toUpperCase(), name: c })) });
    await prisma.user.createMany({ data: Object.entries(PEOPLE).map(([who, p]) => ({ id: pid(who), email: `${pid(who)}@nordlys.invalid`, name: who, roleId: pid(p.role), customerId: "customer" in p ? pid(p.customer === true ? "mossgate" : "brinefox") : null })) });
    await prisma.system.create({ data: { id: pid("system"), key: `S${RUN}`.toUpperCase(), name: "Portal", customerId: pid("mossgate"), owners: { create: { userId: pid("owner") } } } });
    for (const id of [E, OTHER]) {
      await prisma.engagement.create({
        data: {
          id, code: `S-${RUN}-${id === E ? 1 : 2}`, title: "Customer portal", type: "web_app", status: "delivered", customerId: pid("mossgate"),
          systems: { create: { systemId: pid("system") } },
          members: { create: Object.entries(PEOPLE).flatMap(([who, p]) => ("team" in p ? [{ userId: pid(who), role: p.team }] : [])) },
        },
      });
    }
  });
  let pdf = "";
  let version = "";
  beforeEach(async () => {
    await org({ pdfPasswords: "choose", reportLinks: true, reportLinkDays: 90, emailEnabled: false });
    await prisma.counter.deleteMany();
    await prisma.activityEvent.deleteMany({ where: { engagementId: { in: [E, OTHER] } } });
    await prisma.reportVersion.deleteMany({ where: { engagementId: { in: [E, OTHER] } } });
    await prisma.asset.deleteMany({ where: { engagementId: { in: [E, OTHER] } } });
    await prisma.pdfPassword.deleteMany();
    await prisma.engagement.updateMany({ data: { status: "delivered", pdfProtected: false } });
    await prisma.user.updateMany({ data: { isActive: true } });
    pdf = (await utils.storeAsset(samplePdf(), { kind: "pdf", originalName: "PT-26-011 Customer portal v1.pdf", userId: pid("lead"), engagementId: E })).id;
    version = (await prisma.reportVersion.create({ data: { engagementId: E, number: 1, content: {}, data: {}, meta: {}, components: [], pdfAssetId: pdf } })).id;
  });
  afterAll(async () => {
    await prisma.engagement.deleteMany({ where: { id: { in: [E, OTHER] } } });
    await prisma.system.deleteMany({ where: { id: pid("system") } });
    await prisma.user.deleteMany({ where: { id: { startsWith: `share-${RUN}` } } });
    await prisma.customer.deleteMany({ where: { id: { startsWith: `share-${RUN}` } } });
    await prisma.role.deleteMany({ where: { id: { startsWith: `share-${RUN}` } } });
    await prisma.$disconnect();
    await rm(uploads, { recursive: true, force: true });
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const PASSWORD = "engagements/[id]/pdf-password/index.put";
  const SHOW = "engagements/[id]/pdf-password/show.post";
  const LINKS = "engagements/[id]/links/index";
  const show = async (who: keyof typeof PEOPLE = "lead", id = E) => (await ask<{ password: string }>(SHOW, { who, id })).got?.password;
  const file = async (who: keyof typeof PEOPLE, headers = {}) => ask<Buffer>("assets/[id].get", { who, id: pdf, headers });

  describe("the password of an engagement", () => {
    it("is on every PDF that leaves once it is on, whoever gets it, and off again as before", async () => {
      expect(await reading((await file("owner")).got)).toEqual(WHOLE);
      expect((await ask(PASSWORD, { who: "lead", body: { on: true } })).got).toEqual({ mode: "choose", on: true });
      const password = await show();
      expect(password).toMatch(/^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/);
      for (const who of ["lead", "tester", "owner", "contact"] as const) {
        const { got, headers } = await file(who);
        expect(await reading(got), who).toEqual(ASKS);
        expect(await reading(got, password), who).toEqual(WHOLE);
        expect(Number(headers["Content-Length"])).toBe(got.length);
      }
      // What is stored stays as it was made.
      expect((await utils.readAsset((await prisma.asset.findUniqueOrThrow({ where: { id: pdf } })).path)).equals(samplePdf())).toBe(true);
      await ask(PASSWORD, { who: "lead", body: { on: false } });
      expect(await reading((await file("owner")).got)).toEqual(WHOLE);
    });

    it("changes for versions delivered before too, and a browser doesn't show its old copy", async () => {
      await ask(PASSWORD, { who: "lead", body: { on: true } });
      const before = await file("lead");
      const old = await show();
      expect((await file("lead", { "if-none-match": before.headers.ETag })).headers.status).toBe("304");
      await ask(PASSWORD, { who: "lead", body: { password: "lantern-gravel-otter" } });
      const after = await file("lead", { "if-none-match": before.headers.ETag });
      expect(await reading(after.got, old)).toEqual(WRONG);
      expect(await reading(after.got, "lantern-gravel-otter")).toEqual(WHOLE);
      // Another one that is made here, and off and on keeps the last.
      await ask(PASSWORD, { who: "lead", body: { password: null } });
      const made = await show();
      expect(made).not.toBe("lantern-gravel-otter");
      await ask(PASSWORD, { who: "lead", body: { on: false } });
      await ask(PASSWORD, { who: "lead", body: { on: true } });
      expect(await show()).toBe(made);
    });

    it("is for whoever leads it to change, and has to be a good one", async () => {
      for (const who of ["tester", "leaving"] as const) expect((await ask(PASSWORD, { who, body: { on: true } })).status, who).toBe(403);
      for (const who of ["owner", "contact", "stranger", "elsewhere"] as const) expect((await ask(PASSWORD, { who, body: { on: true } })).status, who).toBe(404);
      expect((await ask(PASSWORD, { who: "lead", body: { password: "lantern-gravel-otter" } })).status).toBe(409);
      await ask(PASSWORD, { who: "lead", body: { on: true } });
      for (const password of ["short", "customer portal 1", "mossgate-mossgate", ""]) expect((await ask(PASSWORD, { who: "lead", body: { password } })).status, password).toBe(400);
    });

    it("is read by those who can get the PDF, and that is written down", async () => {
      expect(await ask(SHOW, { who: "lead" })).toMatchObject({ status: 409, said: expect.stringContaining("no password") });
      await ask(PASSWORD, { who: "lead", body: { on: true } });
      const password = await show();
      for (const who of ["tester", "owner", "contact"] as const) expect(await show(who), who).toBe(password);
      for (const who of ["stranger", "elsewhere"] as const) expect((await ask(SHOW, { who })).status, who).toBe(404);
      await prisma.engagement.update({ where: { id: E }, data: { status: "reporting" } });
      expect((await ask(SHOW, { who: "owner" })).status).toBe(404);
      expect((await events("read_pdf_password")).map((e) => e.actorId)).toEqual(["lead", "tester", "owner", "contact"].map(pid));
      expect(JSON.stringify(await prisma.activityEvent.findMany({ where: { engagementId: E } }))).not.toContain(password);
      const { password: stored } = await prisma.pdfPassword.findUniqueOrThrow({ where: { engagementId: E } });
      expect(stored).toMatch(/^enc:v1:/);
      expect(stored).not.toContain(password);
    });

    it("can't be left out where the organisation always wants one", async () => {
      await org({ pdfPasswords: "always" });
      expect(await ask(PASSWORD, { who: "lead", body: { on: false } })).toMatchObject({ status: 409, said: expect.stringContaining("Your organisation") });
      // Nobody chose anything, and many ask at once: there is one password.
      const all = await Promise.all((["lead", "tester", "owner", "contact"] as const).map((who) => show(who)));
      expect(new Set(all).size).toBe(1);
      expect(await reading((await file("owner")).got)).toEqual(ASKS);
      expect(await reading((await file("owner")).got, all[0])).toEqual(WHOLE);
    });

    it("isn't there where the organisation never wants one", async () => {
      await ask(PASSWORD, { who: "lead", body: { on: true } });
      await org({ pdfPasswords: "never" });
      expect(await reading((await file("owner")).got)).toEqual(WHOLE);
      expect((await ask(PASSWORD, { who: "lead", body: { on: true } })).status).toBe(409);
      expect((await ask(SHOW, { who: "lead" })).status).toBe(409);
    });

    it("lets nothing out when it can't be read, or when nobody knows whose the PDF is", async () => {
      await ask(PASSWORD, { who: "lead", body: { on: true } });
      await show();
      const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
      await prisma.pdfPassword.update({ where: { engagementId: E }, data: { password: "enc:v1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" } });
      expect(await file("lead")).toMatchObject({ status: 409, said: expect.stringContaining("Generate a new password") });
      error.mockRestore();
      await ask(PASSWORD, { who: "lead", body: { password: null } });
      expect((await file("lead")).status).toBe(200);
      await prisma.asset.update({ where: { id: pdf }, data: { engagementId: null } });
      expect(await file("lead")).toMatchObject({ status: 409, said: expect.stringContaining("Download the report again") });
    });

    it("is on what a plugin makes, when that is a PDF", async () => {
      await ask(PASSWORD, { who: "lead", body: { on: true } });
      const out = await utils.asItLeaves(samplePdf(), E);
      expect(await reading(out)).toEqual(ASKS);
      const csv = Buffer.from("number,title\n1,IDOR\n");
      expect(await utils.asItLeaves(csv, E)).toBe(csv);
    });
  });

  describe("a link", () => {
    const until = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
    const make = (o: { who?: keyof typeof PEOPLE; days?: number; id?: string; version?: number; recipient?: string } = {}) =>
      ask<{ link: { id: string; state: string }; path: string; password: string }>(`${LINKS}.post`, { who: o.who ?? "lead", id: o.id, body: { version: o.version ?? 1, recipient: o.recipient ?? "Ingrid, Mossgate", until: until(o.days ?? 14) } });
    async function made(o: Parameters<typeof make>[0] = {}) {
      const r = await make(o);
      expect(r.said).toBe("");
      return { id: r.got.link.id, token: r.got.path.split("#")[1]!, password: r.got.password };
    }
    const look = (token: string) => ask<{ works: boolean; pdfPassword?: boolean }>("shared/look.post", { body: { token } });
    const fetch = (token: string, password: string, ip?: string) => ask<Buffer>("shared/open.post", { body: { token, password }, ip });
    const list = async () => (await ask<{ items: { id: string; state: string; opened: number; firstOpenedAt: string | null; recipient: string; by: string }[] }>(`${LINKS}.get`, { who: "lead" })).got.items;
    const GONE = { status: 404, said: "This link doesn't work. It has expired or been revoked, or part of it is missing." };

    it("gives the PDF to whoever has the password, and says so in the log", async () => {
      const { token, password, id } = await made();
      expect(token).toMatch(/^[\w-]{43}$/);
      expect((await look(token)).got).toEqual({ works: true, until: expect.any(String), pdfPassword: false });
      // Typed as it was heard.
      const r = await fetch(token, ` ${password.toUpperCase().replaceAll("-", " ")} `);
      expect(await reading(r.got)).toEqual(WHOLE);
      expect(r.headers).toMatchObject({ "Content-Type": "application/pdf", "Content-Disposition": expect.stringContaining("Customer%20portal") });
      await fetch(token, password);
      expect(await list()).toMatchObject([{ id, state: "open", opened: 2, recipient: "Ingrid, Mossgate", by: "lead" }]);
      const opened = await events("opened_report_link");
      expect(opened.map((e) => [e.actorId, e.ip, (e.metadata as { first: boolean }).first])).toEqual([[null, "198.51.100.7", true], [null, "198.51.100.7", false]]);
      expect(await events("made_report_link")).toHaveLength(1);
      // Neither of the two is kept anywhere.
      const kept = JSON.stringify([await prisma.reportLink.findMany(), await prisma.activityEvent.findMany({ where: { engagementId: E } }), await prisma.counter.findMany()]);
      for (const secret of [token, password, password.replaceAll("-", "")]) expect(kept).not.toContain(secret);
    });

    it("is for whoever may deliver the report to make, see and end", async () => {
      for (const [who, status] of [["tester", 403], ["owner", 404], ["contact", 404], ["stranger", 404], ["elsewhere", 404]] as const) {
        expect((await make({ who })).status, who).toBe(status);
        expect((await ask(`${LINKS}.get`, { who })).status, who).toBe(status);
      }
      const { id, token, password } = await made();
      const end = (who: keyof typeof PEOPLE, engagement = E) => ask("engagements/[id]/links/[link].delete", { who, id: engagement, more: { link: id } });
      expect((await end("tester")).status).toBe(403);
      expect((await end("owner")).status).toBe(404);
      // Not by way of another engagement they lead.
      expect((await end("lead", OTHER)).status).toBe(404);
      expect((await fetch(token, password)).status).toBe(200);
      expect((await end("lead")).status).toBe(200);
      expect(await fetch(token, password)).toMatchObject(GONE);
      expect((await end("lead")).status).toBe(200);
      expect(await events("ended_report_link")).toHaveLength(1);
    });

    it("says the same when it ended, when it never was and when it isn't allowed now", async () => {
      const link = await made();
      const nobodys = randomBytes(32).toString("base64url");
      const says = async (token: string) => [(await look(token)).got, await fetch(token, link.password).then(({ status, said }) => ({ status, said }))];
      const never = [{ works: false }, GONE];
      expect(await says(nobodys)).toEqual(never);
      expect(await says("")).toEqual(never);

      await org({ reportLinks: false });
      expect(await says(link.token)).toEqual(never);
      expect((await make()).status).toBe(404);
      await org({ reportLinks: true });
      expect((await look(link.token)).got).toMatchObject({ works: true });

      await prisma.engagement.update({ where: { id: E }, data: { status: "reporting" } });
      expect(await says(link.token)).toEqual(never);
      expect((await make()).status).toBe(409);
      await prisma.engagement.update({ where: { id: E }, data: { status: "closed" } });
      expect((await look(link.token)).got).toMatchObject({ works: true });

      const theirs = await made({ who: "leaving" });
      expect((await look(theirs.token)).got).toMatchObject({ works: true });
      await prisma.user.update({ where: { id: pid("leaving") }, data: { isActive: false } });
      expect(await says(theirs.token)).toEqual(never);

      await prisma.reportLink.update({ where: { id: link.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      expect(await says(link.token)).toEqual(never);
      expect((await list()).map((l) => l.state)).toEqual(["orphaned", "expired"]);
      expect(await events("opened_report_link")).toEqual([]);
    });

    it("goes with its version", async () => {
      const { token } = await made();
      await prisma.reportVersion.delete({ where: { id: version } });
      expect((await look(token)).got).toEqual({ works: false });
      expect(await prisma.reportLink.count()).toBe(0);
    });

    it("lasts no longer than the organisation lets one, and needs a version that was delivered", async () => {
      await org({ reportLinkDays: 7 });
      expect(await make({ days: 9 })).toMatchObject({ status: 400, said: "A link can be valid for at most 7 days." });
      const { token } = await made({ days: 7 });
      expect((await make({ days: -1 })).status).toBe(400);
      expect((await make({ days: 7, recipient: "  " })).status).toBe(400);
      expect((await make({ days: 7, version: 2 })).status).toBe(404);
      await prisma.reportLink.updateMany({ data: { createdAt: new Date(Date.now() - 5 * 86_400_000) } });
      expect((await look(token)).got).toMatchObject({ works: true });
      await org({ reportLinkDays: 4 });
      expect((await look(token)).got).toEqual({ works: false });
    });

    it("can't be guessed at for long, and one who guesses doesn't lock the others out at once", async () => {
      const { token, password } = await made();
      const wrong = (ip: string) => fetch(token, "aaaa-bbbb-cccc", ip);
      for (let i = 0; i < 8; i++) expect(await wrong("203.0.113.5")).toMatchObject({ status: 401, said: "Wrong password." });
      expect((await wrong("203.0.113.5")).status).toBe(429);
      expect((await fetch(token, password, "203.0.113.5")).status).toBe(429);
      expect((await fetch(token, password, "203.0.113.6")).status).toBe(200);
      expect(await events("report_link_refused")).toHaveLength(8);
      expect((await events("report_link_refused"))[0]).toMatchObject({ actorId: null, ip: "203.0.113.5" });
      // From many places the link itself is closed for a while, after 40 in all.
      for (let i = 0; i < 32; i++) expect((await wrong(`203.0.113.${50 + Math.floor(i / 8)}`)).status).toBe(401);
      expect((await wrong("203.0.113.99")).status).toBe(429);
    });

    it("lets nobody try addresses", async () => {
      for (let i = 0; i < 20; i++) expect((await fetch(randomBytes(32).toString("base64url"), "x")).status).toBe(404);
      expect((await fetch(randomBytes(32).toString("base64url"), "x")).status).toBe(429);
    });

    it("gives a PDF with the engagement's password, and says that there is one", async () => {
      await ask(PASSWORD, { who: "lead", body: { on: true } });
      const { token, password } = await made();
      expect((await look(token)).got).toMatchObject({ works: true, pdfPassword: true });
      const { got } = await fetch(token, password);
      expect(await reading(got, password)).toEqual(WRONG);
      expect(await reading(got, await show())).toEqual(WHOLE);
    });

    it("asks for the PDF again when it was never made, and doesn't count that", async () => {
      await prisma.reportVersion.update({ where: { id: version }, data: { pdfAssetId: null } });
      const waiting = () => prisma.job.findMany({ where: { type: "pdf", payload: { path: ["engagementId"], equals: E } } });
      const { token, password } = await made();
      expect(await fetch(token, password)).toMatchObject({ status: 409, said: expect.stringContaining("still being generated") });
      expect((await waiting()).map((j) => j.payload)).toEqual([{ engagementId: E, version: 1, attach: true }]);
      expect(await list()).toMatchObject([{ opened: 0, firstOpenedAt: null }]);
      await prisma.job.deleteMany({ where: { id: { in: (await waiting()).map((j) => j.id) } } });
    });

    it("tells whoever made it the first time only", async () => {
      await org({ emailEnabled: true });
      const { token, password, id } = await made();
      await fetch(token, password);
      await fetch(token, password);
      const mail = () => prisma.email.findMany({ where: { engagementId: E } });
      await vi.waitFor(async () => expect(await mail()).toHaveLength(1));
      await new Promise((r) => setTimeout(r, 200));
      expect(await mail()).toMatchObject([{ userId: pid("lead"), kind: "link_opened", data: { link: id } }]);
      await prisma.email.deleteMany({ where: { engagementId: E } });
    });
  });
});
