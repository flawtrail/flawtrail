import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { SAMPLE_META, SAMPLE_REPORT_DATA, build, defaultMeta, parseThemeTokens } from "@flawtrail/core";
import { closeDb, db, sniffMime, themePrintSubject, there, verifyToken } from "@flawtrail/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// The draft of a theme as a file: what the worker asks the web app for, and how long the
// file is there. Who may have one is tested where they ask (apps/web/test/theme-files.test.ts).

const hasDb = !!process.env.TEST_DATABASE_URL;
let files: typeof import("../src/theme-files");
let asked: { path: string; subject: string | null }[] = [];
const report = { content: build.doc(build.p("Something to read")), meta: defaultMeta(SAMPLE_META), data: SAMPLE_REPORT_DATA, tokens: parseThemeTokens({}), components: [], fields: [], versions: [] };
const server = createServer((req, res) => {
  const { pathname, searchParams } = new URL(req.url!, "http://x");
  asked.push({ path: pathname, subject: verifyToken(searchParams.get("pt")) });
  res.end(JSON.stringify(report));
});

const TYPES = ["theme-pdf", "theme-docx", "theme-sheet"];
const job = (o: object = {}) => db.Job.create({ type: "theme-docx", payload: { themeId: "t1", revision: "r1", draft: {} }, status: "running", ...o });

describe.skipIf(!hasDb)("the draft of a theme as a file", () => {
  beforeAll(async () => {
    process.env.SECRETS_KEY ??= "a-key-for-tests-only-of-more-than-32-characters";
    files = await import("../src/theme-files");
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  });
  afterAll(async () => {
    await db.Job.where((j) => j.type.in(TYPES)).deleteAndCount();
    server.close();
    await closeDb();
  });

  it("is made of the draft that was asked for, and stays in the job", async () => {
    asked = [];
    const { data } = await files.runThemeFile(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, await job());
    expect(sniffMime(Buffer.from(data, "base64"))).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(asked[0]).toEqual({ path: "/api/print/theme/t1", subject: themePrintSubject("t1", "r1") });
  });

  it("is gone after an hour, and nothing before that", async () => {
    await db.Job.where((j) => j.type.in(TYPES)).deleteAndCount();
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
    const old = await Promise.all([job({ status: "done", finishedAt: ago(61) }), job({ type: "theme-pdf", status: "failed", finishedAt: ago(61) }), job({ type: "theme-sheet", status: "done", finishedAt: ago(61) })]);
    const kept = await Promise.all([job({ status: "done", finishedAt: ago(59) }), job(), job({ type: "pdf", status: "done", finishedAt: ago(600) })]);
    await files.tidyThemeFiles(db);
    for (const { id } of old) expect(await db.Job.first({ id })).toBeNull();
    for (const { id } of kept) there(await db.Job.first({ id }));
    await db.Job.where({ id: kept[2]!.id }).deleteFirst();
  });
});
