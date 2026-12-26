import { describe, expect, it, vi } from "vitest";
import { zip } from "../server/utils/zip";
import { decodeScanText } from "../server/utils/imports";
import { SCAN_FILE_LIMITS, scanFiles } from "../server/utils/plugins/scan-files";

vi.stubGlobal("decodeScanText", decodeScanText);

const pack = (files: Record<string, string>) => Buffer.from(zip(Object.entries(files).map(([path, text]) => ({ path, data: Buffer.from(text) }))));
const ENDINGS = [".zip", ".json"];

describe("the files of an import", () => {
  it("are the ones with the tool's endings, read when they are asked for", async () => {
    const files = await scanFiles("export.zip", pack({ "a/users.json": "[1]", "computers.JSON": "[2]", "notes.txt": "no", "__MACOSX/._users.json": "no" }), ENDINGS);
    expect(files.list).toEqual([{ name: "a/users.json", size: 3 }, { name: "computers.JSON", size: 3 }]);
    expect(await Promise.all(["computers.JSON", "a/users.json", "notes.txt", "../users.json"].map((n) => files.part(n)))).toEqual([{ text: "[2]", next: null }, { text: "[1]", next: null }, null, null]);
  });

  it("are the one file when it isn't a ZIP", async () => {
    const files = await scanFiles("users.json", Buffer.from("[1]"), ENDINGS);
    expect(files.list).toEqual([{ name: "users.json", size: 3 }]);
    expect(await files.part("users.json")).toEqual({ text: "[1]", next: null });
    expect(await files.part("other.json")).toBeNull();
  });

  it("come in parts that never cut a character in two", async () => {
    const whole = `\uFEFFa${"Łø😀\n".repeat(900_000)}`;
    for (const data of [Buffer.from(whole), Buffer.from(whole, "utf16le"), pack({ "users.json": whole })]) {
      const files = await scanFiles("users.json", data, ENDINGS);
      const parts: string[] = [];
      for (let from: number | null = 0; from !== null; ) {
        const part: { text: string; next: number | null } = (await files.part("users.json", from))!;
        parts.push(part.text);
        from = part.next;
      }
      expect(parts.length).toBeGreaterThan(1);
      expect(parts.join("") === whole.slice(1)).toBe(true);
    }
  });

  it("can't be read in circles", async () => {
    const files = await scanFiles("x.zip", pack({ "a.json": "x".repeat(4_000_000), "b.json": "[]" }), ENDINGS);
    const circles = async () => {
      for (let i = 0; i < 400; i++) await files.part(i % 2 ? "b.json" : "a.json");
    };
    await expect(circles()).rejects.toThrow("too often");
  }, 30_000); // it unpacks more than a gigabyte before it is stopped

  it("says what is wrong with a ZIP before anything is unpacked", async () => {
    await expect(scanFiles("x.zip", pack({ "readme.txt": "hi" }), ENDINGS)).rejects.toThrow("nothing in x.zip that this tool makes (.json)");
    await expect(scanFiles("x.zip", pack({ "a.json": "[]" }).subarray(0, 40), ENDINGS)).rejects.toThrow("couldn't be opened");
    await expect(scanFiles("x.zip", pack(Object.fromEntries(Array.from({ length: SCAN_FILE_LIMITS.files + 1 }, (_, i) => [`${i}.json`, "[]"]))), ENDINGS)).rejects.toThrow("more than 200 files");

    const good = pack({ "a.json": "[]", "b.json": "[]" });
    const claim = (size: number, at = good.indexOf(Buffer.from("PK\x01\x02", "latin1"))) => {
      const b = Buffer.from(good);
      b.writeUInt32LE(size, at + 24);
      return b;
    };
    await expect(scanFiles("x.zip", claim(SCAN_FILE_LIMITS.file + 1), ENDINGS)).rejects.toThrow("a.json is larger than 150 MB");
    // Smaller than it says is wrong too, but only that file is lost.
    const files = await scanFiles("x.zip", claim(50), ENDINGS);
    await expect(files.part("a.json")).rejects.toThrow("couldn't be opened");
    expect(await files.part("b.json")).toEqual({ text: "[]", next: null });
  });
});
