import { randomBytes, randomUUID, createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ASSET_LIMITS, checkFiles, filesToMove, getPrisma, readAssetFile, removeUnusedEvidence, s3Settings, sniffMime, storeAsset, tidyWordFiles } from "@flawtrail/db";
import { bucket, s3Url } from "../../../packages/db/src/files/s3";
import { folder, places, type FilePlace, type Places } from "../../../packages/db/src/files/places";
import { seal, sealedState, unseal } from "../../../packages/db/src/files/seal";
import { moveFiles } from "../../../packages/db/src/files/move";
import { signatureProblem, startS3, type S3 } from "./s3-server";

// Where uploads are kept: encrypted, in a folder or a bucket, and how they move
// from one to the other. The bucket is a small server of our own. What needs
// records runs against a database for tests (database.ts), in a folder of its own.
const hasDb = !!process.env.TEST_DATABASE_URL;
const prisma = hasDb ? getPrisma() : (null as never);

// 80 MB files and hundreds of small ones take a while on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

const KEY = "a-key-for-tests-only-of-more-than-32-characters";
const ME = `test-${randomUUID()}`;
let base: string;
/** The folder for uploads, in one with something else in it. */
let dir: string;
let s3: S3;

for (const name of Object.keys(process.env)) if (name.startsWith("S3_")) delete process.env[name];

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "files-test-"));
  dir = join(base, "uploads");
  // As people write it: forward slashes, also on Windows, and one at the end.
  process.env.UPLOADS_DIR = `${dir.replaceAll("\\", "/")}/`;
  s3 = await startS3();
});
beforeEach(() => vi.stubEnv("SECRETS_KEY", KEY));
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  s3.trouble = () => undefined;
  s3.files.clear();
  s3.seen.length = 0;
  if (hasDb) await prisma.asset.deleteMany({ where: { createdById: { startsWith: ME } } });
  await rm(dir, { recursive: true, force: true });
});
afterAll(async () => {
  await s3.close();
  await rm(base, { recursive: true, force: true });
  if (hasDb) await prisma.$disconnect();
});

const useBucket = (more: Record<string, string> = {}) => {
  const env = { S3_ENDPOINT: s3.endpoint, S3_REGION: s3.keys.region, S3_BUCKET: s3.bucket, S3_ACCESS_KEY_ID: s3.keys.id, S3_SECRET_ACCESS_KEY: s3.keys.secret, ...more };
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
};
/** The start of a PNG of 1 × 1. */
const PNG = Buffer.from("89504e470d0a1a0a0000000d494844520000000100000001", "hex");
const picture = (bytes = 2000) => Buffer.concat([PNG, randomBytes(bytes)]);
const hashOf = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const pathOf = (data: Buffer, kind = "evidence") => `${kind}/${hashOf(data).slice(0, 2)}/${hashOf(data)}.png`;
const onDisk = (path: string) => join(dir, path);
async function put(path: string, data: Buffer) {
  await mkdir(dirname(onDisk(path)), { recursive: true });
  await writeFile(onDisk(path), data);
}
/** A file in the folder, with its record. */
async function kept(data = picture(), kind = "evidence") {
  const path = pathOf(data, kind);
  await put(path, seal(path, data));
  const row = await prisma.asset.create({ data: { kind, mime: "image/png", size: data.length, sha256: hashOf(data), path, createdById: ME } });
  return { id: row.id, path, data };
}
const upload = (data: Buffer, who = ME) => storeAsset(data, { kind: "evidence", originalName: "proof.png", userId: who });

describe("a stored file", () => {
  const data = picture();
  const path = pathOf(data);

  it("comes back as it was, says nothing about itself, and is never stored the same twice", () => {
    const [a, b] = [seal(path, data), seal(path, data)];
    expect(unseal(path, a)).toEqual(data);
    expect(a.equals(b)).toBe(false);
    expect(a.includes(PNG)).toBe(false);
    expect(a.includes(data.subarray(100, 116))).toBe(false);
    expect(a.length).toBe(data.length + 44);
  });

  // Made with another implementation (Python). When this fails, the files of every installation have become unreadable.
  it("can still be read by every later version", () => {
    const known = Buffer.from("7365616c65640001eab99c12109b484d000102030405060708090a0be13416d7297742e54b9c553aa5f0de1ec69be970e330175867256148a81c2f06bd710e2e", "hex");
    expect(unseal("pdf/c3/c31937635ef294721ddba1f1421268391a93d29b56d4c0c6e5050fb4fbf6e433.pdf", known).toString()).toBe("%PDF-1.7 a small one");
  });

  it("is refused after any change", () => {
    const good = seal(path, data);
    for (const at of [16, 27, 28, 1000, good.length - 17, good.length - 16, good.length - 1]) {
      const bad = Buffer.from(good);
      bad[at]! ^= 1;
      expect(() => unseal(path, bad), `byte ${at}`).toThrow("damaged or changed");
    }
    for (const bad of [good.subarray(0, -1), good.subarray(0, 40), good.subarray(0, 16), Buffer.concat([good, Buffer.of(0)])]) expect(() => unseal(path, bad)).toThrow("damaged or changed");
  });

  it("can't stand in for another one", () => {
    expect(() => unseal(pathOf(picture()), seal(path, data))).toThrow("damaged or changed");
  });

  it("says when it was made with another key, or by a later version", () => {
    const good = seal(path, data);
    const later = Buffer.from(good);
    later[7] = 2;
    expect(() => unseal(path, later)).toThrow("newer version");
    vi.stubEnv("SECRETS_KEY", `${KEY}-another`);
    expect(() => unseal(path, good)).toThrow("another SECRETS_KEY");
  });

  it("is refused when it isn't encrypted, whatever it holds", () => {
    for (const bad of [data, picture(), Buffer.alloc(0)]) expect(() => unseal(path, bad)).toThrow("damaged or changed");
  });
});

describe("the settings for a bucket", () => {
  const good = { S3_ENDPOINT: "https://s3.example.com", S3_REGION: "eu-1", S3_BUCKET: "evidence.files", S3_ACCESS_KEY_ID: "id", S3_SECRET_ACCESS_KEY: "very-secret" };

  it("are off without any, and complete with these", () => {
    expect(s3Settings({ S3_BUCKET: " " })).toBeNull();
    expect(s3Url(s3Settings({ ...good, S3_PREFIX: "/a/b/" })!, "image/x").href).toBe("https://s3.example.com/evidence.files/a/b/image/x");
    expect(s3Url(s3Settings({ ...good, S3_VIRTUAL_HOSTED: "true" })!, "image/x").href).toBe("https://evidence.files.s3.example.com/image/x");
  });

  it.each([
    ...Object.keys(good).map((k) => [k, { ...good, [k]: "" }] as const),
    ["S3_ENDPOINT", { S3_PREFIX: "a" }] as const,
    ...["s3.example.com", "ftp://s3.example.com", "https://s3.example.com/bucket", "https://a:b@s3.example.com", "https://s3.example.com?x"].map((v) => ["S3_ENDPOINT", { ...good, S3_ENDPOINT: v }] as const),
    ...["..", "a/b", "a b", "x"].map((v) => ["S3_BUCKET", { ...good, S3_BUCKET: v }] as const),
    ...["../b", "a/../b", "a//b", "a?b", "a b"].map((v) => ["S3_PREFIX", { ...good, S3_PREFIX: v }] as const),
    ["S3_VIRTUAL_HOSTED", { ...good, S3_VIRTUAL_HOSTED: "yes" }] as const,
  ])("are refused when %s is wrong, without the secret in the message", (name, env) => {
    expect(() => s3Settings(env)).toThrow(name);
    expect(() => s3Settings(env)).not.toThrow("very-secret");
  });
});

describe("the bucket", () => {
  const place = () => bucket(s3Settings(process.env)!);

  // The example in Amazon's own documentation, so the check isn't only as good as our reading of it.
  it("is checked by a server that knows a right signature", () => {
    const example = {
      method: "GET",
      url: "/test.txt",
      body: Buffer.alloc(0),
      headers: {
        host: "examplebucket.s3.amazonaws.com",
        range: "bytes=0-9",
        "x-amz-content-sha256": hashOf(Buffer.alloc(0)),
        "x-amz-date": "20130524T000000Z",
        authorization: "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
      },
    };
    const keys = { id: "AKIAIOSFODNN7EXAMPLE", secret: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", region: "us-east-1" };
    const then = Date.UTC(2013, 4, 24);
    expect(signatureProblem(example, keys, then)).toBeNull();
    expect(signatureProblem({ ...example, url: "/other.txt" }, keys, then)).toBe("SignatureDoesNotMatch");
    expect(signatureProblem(example, keys)).toBe("RequestTimeTooSkewed");
  });

  it("keeps, gives, and deletes files", async () => {
    useBucket({ S3_PREFIX: "one/two" });
    const data = randomBytes(5000);
    await place().write("image/x", data);
    expect([...s3.files.keys()]).toEqual(["one/two/image/x"]);
    expect(await place().read("image/x")).toEqual(data);
    expect(await place().head("image/x", 16)).toEqual(data.subarray(0, 16));
    await place().remove("image/x");
    await place().remove("image/x");
    expect(await place().read("image/x")).toBeNull();
    expect(await place().head("image/x", 16)).toBeNull();
    s3.files.set("one/two/empty", Buffer.alloc(0));
    expect(await place().head("empty", 16)).toEqual(Buffer.alloc(0));
  });

  it("is addressed by its own host name when asked, signed all the same", async () => {
    useBucket({ S3_ENDPOINT: "https://s3.example.com", S3_VIRTUAL_HOSTED: "true" });
    const sent: [URL, RequestInit][] = [];
    vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => (sent.push([url, init]), new Response("", { status: 200 })));
    try {
      await place().write("image/x", Buffer.from("abc"));
    } finally {
      vi.unstubAllGlobals();
    }
    const [url, init] = sent[0]!;
    expect(url.href).toBe("https://test-files.s3.example.com/image/x");
    expect(signatureProblem({ method: "PUT", url: url.pathname, headers: { ...Object.fromEntries(init.headers as unknown as [string, string][]), host: url.host }, body: Buffer.from("abc") }, s3.keys)).toBeNull();
  });

  it.each([
    ["the secret", { S3_SECRET_ACCESS_KEY: "wrong-secret" }, "Check S3_SECRET_ACCESS_KEY"],
    ["the key", { S3_ACCESS_KEY_ID: "wrong-key" }, "Check S3_ACCESS_KEY_ID"],
    ["the region", { S3_REGION: "wrong-region" }, "Check S3_REGION"],
    // A 404 like a missing file, but nobody may think that the evidence is gone.
    ["the bucket", { S3_BUCKET: "wrong-bucket" }, "Check S3_BUCKET"],
  ])("says that %s is wrong, once and without the value", async (_, env, words) => {
    useBucket(env);
    const e = await place().read("image/x").catch((e) => e);
    expect(e.message).toContain(words);
    expect(e.message).not.toContain("wrong-");
    expect(e.status).toBe(503);
    expect(s3.seen).toHaveLength(1);
  });

  it("doesn't take a web page that says 404 for a missing file, or follow a redirect", async () => {
    useBucket();
    s3.trouble = () => (res) => void res.writeHead(404).end("<h1>Not found</h1>");
    await expect(place().read("image/x")).rejects.toThrow("status 404");
    s3.trouble = () => (res) => void res.writeHead(301, { location: `${s3.endpoint}/elsewhere/x` }).end();
    await expect(place().read("image/x")).rejects.toThrow("status 301");
    expect(s3.seen.some((r) => r.includes("elsewhere"))).toBe(false);
  });

  it("is asked again after a hiccup, three times at most", async () => {
    useBucket();
    const data = randomBytes(100);
    s3.trouble = (_, __, n) => (n === 1 ? "SlowDown" : n === 2 ? "cut" : undefined);
    await place().write("image/x", data);
    expect(s3.files.get("image/x")).toEqual(data);
    s3.trouble = () => "cut";
    s3.seen.length = 0;
    await expect(place().read("image/x")).rejects.toThrow("can't be reached");
    expect(s3.seen).toHaveLength(3);
    s3.trouble = () => "InternalError";
    s3.seen.length = 0;
    await expect(place().read("image/x")).rejects.toThrow("InternalError");
    expect(s3.seen).toHaveLength(3);
  });

  it("isn't waited for forever", async () => {
    useBucket();
    s3.trouble = () => "hang";
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const read = place().read("image/x").catch((e) => e);
    // Real time for the request to arrive, then ten seconds pass.
    await vi.waitUntil(() => s3.seen.length, { interval: 5 }).catch(() => undefined);
    await vi.advanceTimersByTimeAsync(10_000);
    expect((await read).message).toContain("doesn't answer");
    expect(s3.seen).toHaveLength(1);
  });
});

describe("the folder", () => {
  it("reads nothing but uploads, however the path is written", async () => {
    await writeFile(join(base, "a.png"), "secret");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "a.txt"), "secret");
    const x = "a".repeat(64);
    for (const path of ["a.txt", "../a.png", join(base, "a.png"), `image/../../${x}.png`, `image/aa/../../../${x}.png`, `image\\aa\\${x}.png`, `/image/aa/${x}.png`, `image/aa/${x}.png\0`, `image/aa/${x}.png/..`, `other/aa/${x}.png`, ""]) {
      await expect(readAssetFile(path), path).rejects.toThrow("Bad path");
    }
    await expect(folder(dir).read("../a.png")).rejects.toThrow("Bad path");
    await expect(folder(dir).write("../a.png", PNG)).rejects.toThrow("Bad path");
    await expect(readAssetFile(`image/aa/${x}.png`)).rejects.toMatchObject({ status: 404 });
  });

  it("keeps the file it has when the new one isn't right", async () => {
    const disk = folder(dir);
    await disk.write("image/aa/x", Buffer.from("old"));
    const refuse = () => {
      throw new Error("not right");
    };
    await expect(disk.write("image/aa/x", Buffer.from("new"), refuse)).rejects.toThrow();
    expect((await disk.read("image/aa/x"))!.toString()).toBe("old");
    expect(await readdir(join(dir, "image/aa"))).toEqual(["x"]);
  });

  it("replaces files under people who read them", async () => {
    const disk = folder(dir);
    await disk.write("image/aa/x", Buffer.alloc(200_000, 1));
    let going = true;
    const readers = Array.from({ length: 2 }, async () => {
      const seen: number[] = [];
      while (going) {
        seen.push(new Set(await disk.read("image/aa/x")).size);
        await new Promise((r) => setTimeout(r, Math.random() * 30));
      }
      return seen;
    });
    try {
      for (let i = 2; i < 40; i++) await disk.write("image/aa/x", Buffer.alloc(200_000, i));
    } finally {
      going = false;
    }
    expect(new Set((await Promise.all(readers)).flat())).toEqual(new Set([1]));
  });
});

describe.each(["folder", "bucket"])("whether files can be kept, in a %s", (where) => {
  it("is tried for real", async () => {
    if (where === "bucket") useBucket();
    await checkFiles();
    const left = where === "bucket" ? [...s3.files] : await readdir(dir);
    expect(left).toEqual([]);
  });
});

it("a bucket is written to every ten minutes, and right after a failure", async () => {
  useBucket();
  vi.useFakeTimers({ toFake: ["Date"] });
  const kinds = async () => {
    s3.seen.length = 0;
    const error = await checkFiles().catch((e) => e.message);
    return { asked: s3.seen.map((r) => r.split(" ")[0]).join(" "), error };
  };
  const start = Date.now();
  s3.trouble = () => "AccessDenied";
  expect((await kinds()).error).toContain("allowed to read, write, delete and list");
  s3.trouble = () => undefined;
  expect(await kinds()).toEqual({ asked: "PUT GET DELETE GET", error: undefined });
  expect(await kinds()).toEqual({ asked: "GET", error: undefined });
  // A key that may not list gets this for a file that isn't there.
  s3.trouble = (method) => (method === "GET" ? "AccessDenied" : undefined);
  expect((await kinds()).error).toContain("AccessDenied");
  s3.trouble = () => undefined;
  expect((await kinds()).asked).toBe("PUT GET DELETE GET");
  vi.setSystemTime(start + 11 * 60_000);
  expect((await kinds()).asked).toBe("PUT GET DELETE GET");
  // It says it deleted, and didn't.
  vi.setSystemTime(start + 22 * 60_000);
  s3.trouble = (method) => (method === "DELETE" ? (res) => void res.writeHead(204).end() : undefined);
  expect((await kinds()).error).toContain("still there");
});

describe.skipIf(!hasDb).each(["folder", "bucket"])("an upload, in a %s", (where) => {
  beforeEach(() => void (where === "bucket" && useBucket()));
  const stored = async (path: string) => (where === "bucket" ? s3.files.get(path) : await readFile(onDisk(path)));
  const lose = async (path: string) => void (where === "bucket" ? s3.files.delete(path) : await rm(onDisk(path)));

  it("is encrypted, and described as what it was", async () => {
    const data = picture();
    const asset = await upload(data);
    expect(asset).toMatchObject({ size: data.length, sha256: hashOf(data), mime: "image/png", path: pathOf(data) });
    const kept = (await stored(asset.path))!;
    expect(sealedState(kept)).toBe("sealed");
    expect(kept.includes(data.subarray(50, 70))).toBe(false);
    expect(await readAssetFile(asset.path)).toEqual(data);
    expect(existsSync(onDisk(asset.path))).toBe(where === "folder");
  });

  it("is kept once, and comes back when its file or its key was lost or something else is in its place", async () => {
    const data = picture();
    const first = await upload(data);
    const kept = await stored(first.path);
    expect((await upload(data)).id).toBe(first.id);
    expect(await stored(first.path)).toEqual(kept);

    await lose(first.path);
    await expect(readAssetFile(first.path)).rejects.toMatchObject({ status: 404 });
    expect((await upload(data)).id).toBe(first.id);
    expect(await readAssetFile(first.path)).toEqual(data);

    if (where === "bucket") s3.files.set(first.path, data);
    else await put(first.path, data);
    await expect(readAssetFile(first.path)).rejects.toThrow("damaged or changed");
    expect((await upload(data)).id).toBe(first.id);
    expect(await readAssetFile(first.path)).toEqual(data);

    vi.stubEnv("SECRETS_KEY", `${KEY}-another`);
    await expect(readAssetFile(first.path)).rejects.toThrow("another SECRETS_KEY");
    expect((await upload(data)).id).toBe(first.id);
    expect(await readAssetFile(first.path)).toEqual(data);
  });

  it("of text or network traffic is kept with its name, and never under a name that opens it", async () => {
    const page = Buffer.from("<script>alert(document.domain)</script>");
    const named = (data: Buffer, originalName: string) => storeAsset(data, { kind: "evidence", originalName, userId: ME });
    const a = await named(page, "steal.html");
    expect(a).toMatchObject({ mime: "text/plain", originalName: "steal.html", size: page.length });
    expect(a.path).toMatch(/^evidence\/.+\.txt$/);
    expect(await stored(a.path)).not.toContain("script");
    expect(await readAssetFile(a.path)).toEqual(page);
    // The same bytes under another name are another piece of evidence, on the same stored file.
    const b = await named(page, "copy.txt");
    expect([b.id === a.id, b.path === a.path, b.originalName, (await named(page, "copy.txt")).id === b.id]).toEqual([false, true, "copy.txt", true]);
    expect((await named(Buffer.from("d4c3b2a102000400", "hex"), "login.pcap")).mime).toBe("application/vnd.tcpdump.pcap");
  });

  it("that isn't what it says, or too large, is refused", async () => {
    const no = (data: Buffer, originalName: string, kind: "evidence" | "image" = "evidence") => expect(storeAsset(data, { kind, originalName, userId: ME }), originalName).rejects;
    await no(Buffer.from("MZ\0\0"), "notes.txt").toMatchObject({ status: 415 });
    await no(Buffer.from("hello"), "run.bat").toMatchObject({ status: 415 });
    await no(Buffer.from("hello"), "page.html.exe").toMatchObject({ status: 415 });
    await no(Buffer.alloc(10 * 1024 * 1024 + 1, 32), "long.log").toMatchObject({ status: 413 });
    // Only as evidence: what is shown in a text or as a logo has to be a picture.
    await no(Buffer.from("hello"), "notes.txt", "image").toMatchObject({ status: 415 });
    // A picture stays one, whatever it is called.
    expect(await storeAsset(picture(), { kind: "evidence", originalName: "page.html", userId: ME })).toMatchObject({ mime: "image/png" });
    expect(await prisma.asset.count({ where: { createdById: ME } })).toBe(1);
  });

  it("of the largest PDF works", async () => {
    const data = randomBytes(ASSET_LIMITS.pdf);
    data.write("%PDF-1.7\n");
    const asset = await storeAsset(data, { kind: "pdf", userId: ME });
    expect((await readAssetFile(asset.path)).equals(data)).toBe(true);
  });

  it("is deleted with the last record of it", async () => {
    const data = picture();
    const [mine, theirs] = [await upload(data), await upload(data, `${ME}-2`)];
    expect(theirs.id).not.toBe(mine.id);
    expect(await removeUnusedEvidence(mine.id)).toBe(true);
    expect(await readAssetFile(theirs.path)).toEqual(data);
    expect(await removeUnusedEvidence(theirs.id)).toBe(true);
    await expect(readAssetFile(theirs.path)).rejects.toMatchObject({ status: 404 });
  });

  it("survives when somebody else deletes the same picture at that moment", async () => {
    for (let i = 0; i < 25; i++) {
      const data = picture(100);
      const mine = await upload(data);
      const [, theirs] = await Promise.all([removeUnusedEvidence(mine.id), upload(data, `${ME}-2`)]);
      expect(await readAssetFile(theirs.path)).toEqual(data);
    }
  });
});

describe.skipIf(!hasDb)("a report as a Word file", () => {
  /** As much of one as makes it recognised. */
  const word = (parts = "[Content_Types].xml word/document.xml") => Buffer.concat([Buffer.from("504b0304", "hex"), Buffer.from(parts), randomBytes(500)]);
  const save = (data: Buffer, who = ME) => storeAsset(data, { kind: "docx", originalName: "Report.docx", userId: who });
  const ago = (id: string, hours: number) => prisma.asset.update({ where: { id }, data: { createdAt: new Date(Date.now() - hours * 3_600_000) } });

  it("is stored like the others, and only as what it is", async () => {
    const data = word();
    const { path, mime } = await save(data);
    expect(path).toMatch(/^docx\/[0-9a-f]{2}\/[0-9a-f]{64}\.docx$/);
    expect(mime).toBe(sniffMime(data));
    expect(sealedState(await readFile(onDisk(path)))).toBe("sealed");
    expect(await readAssetFile(path)).toEqual(data);
    for (const other of [word("xl/workbook.xml"), picture(), Buffer.from("%PDF-1.7")]) await expect(save(other)).rejects.toMatchObject({ status: 415 });
    await expect(upload(data)).rejects.toMatchObject({ status: 415 });
  });

  it("belongs to whoever asked for it", async () => {
    const data = word();
    const [mine, again, theirs] = [await save(data), await save(data), await save(data, `${ME}-2`)];
    expect(again.id).toBe(mine.id);
    expect(theirs.id).not.toBe(mine.id);
  });

  it("goes after a day, and takes nothing else with it", async () => {
    const [data, shared] = [word(), word()];
    const [old, fresh, mine, theirs, proof] = [await save(data), await save(word()), await save(shared), await save(shared, `${ME}-2`), await upload(picture())];
    for (const a of [old, mine, proof]) await ago(a.id, 25);
    await ago(fresh.id, 23);
    await tidyWordFiles();
    const left = await prisma.asset.findMany({ where: { createdById: { startsWith: ME } }, select: { id: true } });
    expect(left.map((a) => a.id).sort()).toEqual([fresh, theirs, proof].map((a) => a.id).sort());
    await expect(readAssetFile(old.path)).rejects.toMatchObject({ status: 404 });
    expect(await readAssetFile(theirs.path)).toEqual(shared);
  });
});

describe.skipIf(!hasDb)("a bucket that says no", () => {
  beforeEach(() => useBucket());

  it("leaves no record of an upload that failed", async () => {
    s3.trouble = (method) => (method === "PUT" ? "AccessDenied" : undefined);
    const data = picture();
    await expect(upload(data)).rejects.toMatchObject({ status: 503 });
    expect(await prisma.asset.count({ where: { path: pathOf(data) } })).toBe(0);
  });

  it("keeps the record of evidence it didn't delete, so it can be tried again", async () => {
    const asset = await upload(picture());
    s3.trouble = (method) => (method === "DELETE" ? "AccessDenied" : undefined);
    await expect(removeUnusedEvidence(asset.id)).rejects.toThrow("didn't delete a file");
    s3.trouble = () => undefined;
    expect(await removeUnusedEvidence(asset.id)).toBe(true);
    expect(s3.files.size).toBe(0);
  });
});

describe.skipIf(!hasDb)("files that move to the bucket", () => {
  // The database has records of others, whose files aren't in this folder. Only what is in it counts here.
  const move = (at?: Places) => moveFiles(prisma, at);
  const isDone = async (f: { path: string; data: Buffer }) => {
    expect(await readAssetFile(f.path)).toEqual(f.data);
    expect(sealedState(s3.files.get(f.path)!)).toBe("sealed");
    expect(existsSync(onDisk(f.path))).toBe(false);
  };

  it("can be read all the while", async () => {
    const files = [await kept(), await kept(picture(), "image"), await kept(picture(100_000), "logo")];
    const lost = await kept();
    await rm(onDisk(lost.path));
    const orphan = picture();
    await put(pathOf(orphan), seal(pathOf(orphan), orphan));
    useBucket();
    for (const f of files) expect(await readAssetFile(f.path)).toEqual(f.data);
    // Known already, and readable from the folder: nothing to upload.
    expect((await upload(files[0]!.data)).id).toBe(files[0]!.id);
    expect(s3.files.size).toBe(0);
    expect(await filesToMove()).toBe(true);

    const r = await move();
    expect(r).toMatchObject({ moved: 4, problems: [] });
    expect(r.missing).toContain(lost.path);
    for (const f of [...files, { path: pathOf(orphan), data: orphan }]) await isDone(f);
    expect(await filesToMove()).toBe(false);
    expect(await readdir(dir)).toEqual([]);
    expect(await move()).toMatchObject({ moved: 0, problems: [] });
  });

  it("stay where they are without a bucket", async () => {
    const f = await kept();
    expect(await filesToMove()).toBe(false);
    const r = await move();
    expect(r).toMatchObject({ moved: 0, problems: [] });
    expect(r.missing).not.toContain(f.path);
    expect(await readAssetFile(f.path)).toEqual(f.data);
  });

  it("take the place of a broken copy", async () => {
    const f = await kept();
    s3.files.set(f.path, randomBytes(500));
    useBucket();
    expect(await move()).toMatchObject({ moved: 1, problems: [] });
    await isDone(f);
  });

  it("that can't be trusted or read are left as they are", async () => {
    const changed = await kept();
    await put(changed.path, picture());
    const { path } = await upload(picture());
    vi.stubEnv("SECRETS_KEY", `${KEY}-another`);
    useBucket();
    const before = [await readFile(onDisk(changed.path)), await readFile(onDisk(path))];
    const r = await move();
    expect(r.moved).toBe(0);
    expect(Object.fromEntries(r.problems.map((p) => [p.path, p.why]))).toEqual({ [changed.path]: expect.stringContaining("damaged or changed"), [path]: expect.stringContaining("another SECRETS_KEY") });
    expect([await readFile(onDisk(changed.path)), await readFile(onDisk(path))]).toEqual(before);
    expect(s3.files.size).toBe(0);
  });

  it("stay in the folder when the bucket gives back something else", async () => {
    const f = await kept();
    const before = await readFile(onDisk(f.path));
    useBucket();
    s3.trouble = (method, key) => (method === "GET" && key === f.path && s3.files.has(key) ? (res) => void res.end(randomBytes(500)) : undefined);
    const r = await move();
    expect(r.problems).toHaveLength(1);
    expect(await readFile(onDisk(f.path))).toEqual(before);
  });

  it("wait when the storage is down", async () => {
    for (let i = 0; i < 20; i++) await kept(picture(50));
    useBucket();
    s3.trouble = () => "AccessDenied";
    await expect(move()).rejects.toThrow(/Stopped after \d+ of \d+ files.*AccessDenied/);
    expect(await folder(dir).list().next()).toMatchObject({ done: false });
  });

  // Whatever it is doing when it is killed, the next start finishes it.
  it.each(["bucket", "bucket that has them"])("survive being cut off at any point, to a %s", async (where) => {
    class Killed extends Error {}
    for (let at = 1; ; at++) {
      const f = await kept(picture(300));
      useBucket();
      if (where === "bucket that has them") s3.files.set(f.path, await readFile(onDisk(f.path)));
      let step = 0;
      const dies = <T extends FilePlace>(place: T): T =>
        new Proxy(place, {
          get: (t, name) => {
            const call = t[name as keyof T];
            if (typeof call !== "function" || !["read", "head", "write", "remove"].includes(String(name))) return call;
            return async (path: string, ...rest: unknown[]) => {
              if (path !== f.path) return call.call(t, path, ...rest);
              if (++step === at) throw new Killed();
              const r = await call.call(t, path, ...rest);
              if (++step === at) throw new Killed();
              return r;
            };
          },
        });
      const real = places();
      const cut = await move({ main: dies(real.main), before: dies(real.before!), folder: real.folder }).then(() => false, (e) => {
        if (!(e instanceof Killed)) throw e;
        return true;
      });
      expect(await readAssetFile(f.path)).toEqual(f.data);
      expect((await move()).problems).toEqual([]);
      await isDone(f);
      await rm(dir, { recursive: true, force: true });
      if (cut) continue;
      expect(at).toBeGreaterThan(4);
      break;
    }
  });

  it("don't come back when they are deleted while they move", async () => {
    const f = await kept();
    useBucket();
    const real = places();
    const main: FilePlace = {
      ...real.main,
      async write(...args) {
        expect(await removeUnusedEvidence(f.id)).toBe(true);
        await real.main.write(...args);
      },
    };
    await move({ ...real, main });
    expect(s3.files.size).toBe(0);
    expect(existsSync(onDisk(f.path))).toBe(false);
  });

  it("leave no half-written ones behind", async () => {
    const f = await kept();
    const [part, recent] = [1, 2].map(() => `${onDisk(f.path)}.${randomUUID()}.part`) as [string, string];
    await writeFile(part, "half");
    await writeFile(recent, "half");
    await utimes(part, new Date(0), new Date(0));
    await move();
    expect(existsSync(part)).toBe(false);
    expect((await stat(recent)).size).toBe(4);
  });
});
