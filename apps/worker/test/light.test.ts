import { randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Painter } from "@flawtrail/print";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db, hasLight, queueLightCopies, readAssetFile, readLight, removeUnusedEvidence, storeAsset, type AssetKind, all, closeDb, count, startsWith } from "@flawtrail/db";
import { moveFiles } from "../../../packages/db/src/files/move";
import { places } from "../../../packages/db/src/files/places";
import { sealedState } from "../../../packages/db/src/files/seal";
import { makeLightCopies, moves } from "../src/light";
import { claimJob, completeJob, failJob } from "../src/queue";
import { startS3, type S3 } from "./s3-server";

// The light copy of a large picture: who gets one, that it is as secret as its original, and
// that it goes with it. Nothing is drawn here: what Chrome makes of a picture is tested in the
// browser tests of the web app (light-copies.spec.ts).

vi.mock("../src/log", () => ({ log: { info: () => undefined, error: () => undefined } }));
const hasDb = !!process.env.TEST_DATABASE_URL;
const ME = `test-${randomUUID()}`;
let dir: string;
let s3: S3;

beforeAll(async () => {
  dir = process.env.UPLOADS_DIR = await mkdtemp(join(tmpdir(), "light-test-"));
  s3 = await startS3();
});
beforeEach(async () => {
  vi.stubEnv("SECRETS_KEY", "a-key-for-tests-only-of-more-than-32-characters");
  if (hasDb) await db.LightCopy.where(all()).deleteAndCount();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  s3.files.clear();
  await rm(dir, { recursive: true, force: true });
  if (!hasDb) return;
  await db.Asset.where((a) => startsWith(a.createdById, ME)).deleteAndCount();
  await db.LightCopy.where(all()).deleteAndCount();
  await db.Job.where({ type: "pictures" }).deleteAndCount();
});
afterAll(async () => {
  await s3.close();
  await rm(dir, { recursive: true, force: true });
  if (hasDb) await closeDb();
});

const useBucket = () => {
  for (const [k, v] of Object.entries({ S3_ENDPOINT: s3.endpoint, S3_REGION: s3.keys.region, S3_BUCKET: s3.bucket, S3_ACCESS_KEY_ID: s3.keys.id, S3_SECRET_ACCESS_KEY: s3.keys.secret })) vi.stubEnv(k, v);
};
const chunk = (kind: string, data = Buffer.alloc(0)) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  return Buffer.concat([length, Buffer.from(kind), data, Buffer.alloc(4)]);
};
/** A PNG of 2560 × 1440, as far as anybody looks. */
const png = (bytes = 400_000, ...before: Buffer[]) => sized("00000a00000005a0", bytes, ...before);
const sized = (size: string, bytes: number, ...before: Buffer[]) => Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", Buffer.from(`${size}0802000000`, "hex")), ...before, chunk("IDAT", randomBytes(bytes))]);
const GIF = () => Buffer.concat([Buffer.from("GIF89a"), randomBytes(400_000)]);
const webp = (flags: number) => Buffer.concat([Buffer.from("RIFF0000WEBPVP8X"), Buffer.from([10, 0, 0, 0, flags, 0, 0, 0, 255, 9, 0, 159, 5, 0]), randomBytes(400_000)]);
const upload = (data: Buffer, who = ME, kind: AssetKind = "evidence") => storeAsset(data, { kind, originalName: "proof.png", userId: who });
const beside = (path: string) => path.replace(/\.\w+$/, ".light");
const statusOf = async (path: string) => (await db.LightCopy.first({ path }))?.status ?? null;

/** Draws every picture as this. */
const paints = (light: Painter["light"]): Parameters<typeof makeLightCopies>[1] => (work) => work({ light, again: async () => null });
const COPY = png(50_000);
const copies = paints(async () => ({ mime: "image/png", data: COPY, width: 2560, height: 1440 }));

describe("a picture that moves", () => {
  it("is told from one that doesn't", () => {
    expect(moves(png(10, chunk("acTL")), "image/png")).toBe(true);
    // The same letters in the picture itself say nothing.
    expect(moves(Buffer.concat([png(10), chunk("acTL")]), "image/png")).toBe(false);
    expect([moves(webp(2), "image/webp"), moves(webp(0x10), "image/webp")]).toEqual([true, false]);
    expect(moves(png(10), "image/jpeg")).toBe(false);
  });
});

describe.skipIf(!hasDb)("the light copy of a picture", () => {
  it("is made after it was uploaded, and kept beside it, encrypted like it", async () => {
    const data = png();
    const asset = await upload(data);
    expect(await statusOf(asset.path)).toBe("waiting");
    expect(await hasLight(asset)).toBe(false);

    expect(await makeLightCopies(db, copies)).toEqual({ made: 1, without: 0 });
    expect(await hasLight(asset)).toBe(true);
    expect(await readLight(asset.path)).toEqual(COPY);
    const stored = await readFile(join(dir, beside(asset.path)));
    expect(sealedState(stored)).toBe("sealed");
    expect(stored.includes(COPY.subarray(100, 116))).toBe(false);
    // The original is what it was, byte for byte.
    expect(await readAssetFile(asset.path)).toEqual(data);
  });

  it("isn't made of what is small already, moves, is no picture, or would fill the memory of Chrome", async () => {
    for (const data of [png(100_000), GIF(), Buffer.concat([Buffer.from("%PDF-1.7"), randomBytes(400_000)])]) {
      const asset = await upload(data);
      expect(await hasLight(asset)).toBe(false);
      expect(await statusOf(asset.path)).toBeNull();
    }
    const others = [await upload(png(400_000, chunk("acTL"))), await upload(webp(2)), await upload(sized("0000ea600000ea60", 400_000))];
    const light = vi.fn<Painter["light"]>();
    expect(await makeLightCopies(db, paints(light))).toEqual({ made: 0, without: 3 });
    expect(light).not.toHaveBeenCalled();
    for (const a of others) expect(await statusOf(a.path)).toBe("none");
  });

  it("isn't kept when it is hardly smaller, or Chrome can't read the picture", async () => {
    const [heavy, broken] = [await upload(png(300_000)), await upload(png(310_000))];
    await makeLightCopies(db, paints(async ({ data }) => (data.length > 305_000 ? null : { mime: "image/png", data: png(250_000), width: 1, height: 1 })));
    for (const a of [heavy, broken]) {
      expect(await statusOf(a.path)).toBe("none");
      expect(existsSync(join(dir, beside(a.path)))).toBe(false);
      expect(await hasLight(a)).toBe(false);
    }
    // Looking again doesn't ask for it again.
    expect(await makeLightCopies(db, copies)).toEqual({ made: 0, without: 0 });
  });

  it("of one that was there before is made when somebody looks", async () => {
    const asset = await upload(png());
    await db.LightCopy.where(all()).deleteAndCount();
    expect(await makeLightCopies(db, copies)).toEqual({ made: 0, without: 0 });
    // Several people at the same moment.
    expect(await Promise.all([hasLight(asset), hasLight(asset), hasLight(asset)])).toEqual([false, false, false]);
    expect(await makeLightCopies(db, copies)).toEqual({ made: 1, without: 0 });
    expect(await hasLight(asset)).toBe(true);
  });

  it("is made again when it is lost or can't be read", async () => {
    const asset = await upload(png());
    for (const spoil of [() => rm(join(dir, beside(asset.path))), () => writeFile(join(dir, beside(asset.path)), "something else"), async () => void vi.stubEnv("SECRETS_KEY", "another-key-for-tests-only-of-more-than-32-characters")]) {
      await makeLightCopies(db, copies);
      expect(await readLight(asset.path)).toEqual(COPY);
      await spoil();
      expect(await readLight(asset.path)).toBeNull();
      expect(await statusOf(asset.path)).toBe("waiting");
    }
  });

  it.each(["folder", "bucket"])("goes with the last record of its original, in a %s", async (where) => {
    if (where === "bucket") useBucket();
    const data = png();
    const [mine, theirs] = [await upload(data), await upload(data, `${ME}-2`)];
    await makeLightCopies(db, copies);
    expect(await removeUnusedEvidence(mine.id)).toBe(true);
    expect(await readLight(theirs.path)).toEqual(COPY);
    expect(await removeUnusedEvidence(theirs.id)).toBe(true);
    expect(await statusOf(theirs.path)).toBeNull();
    expect(where === "bucket" ? s3.files.size : existsSync(join(dir, beside(theirs.path)))).toBe(where === "bucket" ? 0 : false);
  });

  it("isn't kept when the original was deleted while it was drawn", async () => {
    const asset = await upload(png());
    const slow = paints(async () => (await removeUnusedEvidence(asset.id), { mime: "image/png", data: COPY, width: 1, height: 1 }));
    expect(await makeLightCopies(db, slow)).toEqual({ made: 0, without: 1 });
    expect(existsSync(join(dir, beside(asset.path)))).toBe(false);
    expect(await count(db.LightCopy)).toBe(0);
  });

  it("moves to the bucket with the others, but not when its original is gone", async () => {
    const [stays, goes] = [await upload(png()), await upload(png())];
    await makeLightCopies(db, copies);
    // As when it is deleted by an app that already uses the bucket, at the moment the copy is on its way.
    const at = { ...places(), before: places().folder };
    useBucket();
    const write = places().main.write;
    const main = {
      ...places().main,
      write: async (path: string, data: Buffer, check?: (b: Buffer | null) => void) => {
        if (path === beside(goes.path)) await removeUnusedEvidence(goes.id);
        return write(path, data, check);
      },
    };
    expect(await moveFiles(db, { ...at, main })).toMatchObject({ problems: [] });
    expect([...s3.files.keys()].sort()).toEqual([stays.path, beside(stays.path)].sort());
    expect(await readLight(stays.path)).toEqual(COPY);
  });

  it("is no problem when it is deleted before its copy in the bucket was read back", async () => {
    const picture = await upload(png());
    await makeLightCopies(db, copies);
    const at = { ...places(), before: places().folder };
    useBucket();
    const { main: bucket } = places();
    let deleted: Promise<boolean> | undefined;
    const main = {
      ...bucket,
      write: async (path: string, data: Buffer, check?: (b: Buffer | null) => void) => {
        if (path !== beside(picture.path)) return bucket.write(path, data, check);
        await bucket.write(path, data);
        deleted = removeUnusedEvidence(picture.id);
        await vi.waitUntil(() => !s3.files.has(path));
        check?.(null);
      },
    };
    const { problems, missing } = await moveFiles(db, { ...at, main });
    expect(problems).toEqual([]);
    expect(missing).not.toContain(picture.path);
    expect(await deleted).toBe(true);
    expect([...s3.files.keys()]).toEqual([]);
    expect(existsSync(join(dir, picture.path)) || existsSync(join(dir, beside(picture.path)))).toBe(false);
  });
});

describe.skipIf(!hasDb)("the job that draws them", () => {
  const claim = () => claimJob(db, "me", ["pictures"]);

  it("is only there when pictures wait, and never twice", async () => {
    await queueLightCopies(db);
    expect(await claim()).toBeNull();
    await upload(png());
    await Promise.all([queueLightCopies(db), queueLightCopies(db), queueLightCopies(db)]);
    const job = (await claim())!;
    expect(job).toMatchObject({ id: "pictures" });
    // While one worker is at it, there is none for another.
    await queueLightCopies(db);
    expect(await claim()).toBeNull();
    await completeJob(db, job, {});
    await queueLightCopies(db);
    expect(await claim()).toMatchObject({ id: "pictures", attempts: 1 });
  });

  it("waits a while after it failed", async () => {
    await upload(png());
    await queueLightCopies(db);
    expect(await failJob(db, (await claim())!, "Chrome is away.")).toBe(false);
    await queueLightCopies(db);
    expect(await claim()).toBeNull();
    await queueLightCopies(db, new Date(Date.now() + 6 * 60_000));
    expect(await db.Job.first({ id: "pictures" })).toMatchObject({ status: "queued", error: null });
  });

  it("goes on after a picture that stops Chrome, and gives up on that one", async () => {
    const bad = await upload(png(500_000));
    const good = await upload(png(400_000));
    const crashes = paints(async ({ data }) => {
      if (data.length > 450_000) throw new Error("Target closed");
      return { mime: "image/png", data: COPY, width: 1, height: 1 };
    });
    await expect(makeLightCopies(db, crashes)).rejects.toThrow("Target closed");
    // The other one first, now.
    await expect(makeLightCopies(db, crashes)).rejects.toThrow("Target closed");
    expect(await statusOf(good.path)).toBe("made");
    expect(await makeLightCopies(db, crashes)).toEqual({ made: 0, without: 0 });
    expect(await statusOf(bad.path)).toBe("none");
  });

  it("takes a new page of Chrome now and then", async () => {
    for (let i = 0; i < 25; i++) await upload(png(300_000));
    let pages = 0;
    expect(await makeLightCopies(db, (work) => (pages++, copies!(work)))).toEqual({ made: 25, without: 0 });
    expect(pages).toBe(2);
  });
});
