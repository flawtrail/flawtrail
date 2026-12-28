import { deflateRawSync } from "node:zlib";
import { NARRATIVE_KEYS, pictureFiles, placePictures, readFindings, writeFinding, type DocNode } from "@flawtrail/core";
import { normalizeDocument } from "@flawtrail/editor/collab";
import { describe, expect, it } from "vitest";
import type { Finding } from "../../../plugins/markdown-export/src/gather";
import { properties, writeUp } from "../../../plugins/markdown-export/src/pages";
import { unzip, type FoundFile } from "../app/utils/archives";
import { EXAMPLE_FINDING, chosenFiles, findFindings as readThem } from "../app/utils/finding-files";
import { zip } from "../server/utils/zip";

const findFindings = (files: Parameters<typeof readThem>[0], into: "engagement" | "library" = "engagement") => readThem(files, into, ["en", "nb"]);

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const PDF = Buffer.from("%PDF-1.7\n");
const file = (path: string, data: string | Buffer = ""): FoundFile => ({ path, file: new File([new Uint8Array(Buffer.from(data))], path.split("/").pop()!) });
const pack = (files: Record<string, string | Buffer>) => new File([new Uint8Array(zip(Object.entries(files).map(([path, data]) => ({ path, data: Buffer.from(data) }))))], "notes.zip");
const F = (title: string, text = "") => `# ${title}\nSeverity: low\n## Description\nx\n${text}`;

describe("choosing files", () => {
  it("finds the pictures next to a file, wherever they are written from", async () => {
    const { findings, notes } = await findFindings([
      file("week 12/one.md", F("One", "![A](shots/a%20b.png)\n![B](../shared/B.PNG)\n![[c.png]]\n## Evidence\n![D](/week 12/shots/a b.png)\n[Log](log.pdf)")),
      file("week 12/shots/a b.png", PNG),
      file("shared/b.png", PNG),
      file("attachments/c.png", PNG),
      file("week 12/log.pdf", PDF),
    ]);
    expect(notes).toEqual([]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ title: "One", from: "week 12/one.md", warnings: [] });
    expect([...findings[0]!.files].map(([path, f]) => [path, f.name])).toEqual([["shots/a%20b.png", "a b.png"], ["../shared/B.PNG", "b.png"], ["c.png", "c.png"], ["/week 12/shots/a b.png", "a b.png"], ["log.pdf", "log.pdf"]]);
  });

  it("says what is missing, what can't be kept and what is elsewhere", async () => {
    const { findings } = await findFindings([
      file("one.md", F("One", "![A](a.png)\n![B](b.svg)\n![C](https://a.example/c.png)\n![D](fake.png)\n![E](same.png)\n## Evidence\n![F](gone.png)\n[Page](report.docx)\n```\nkept\n```")),
      file("b.svg", "<svg/>"),
      file("fake.png", "<script>"),
      file("x/same.png", PNG),
      file("y/same.png", PNG),
    ]);
    expect(findings[0]!.warnings).toEqual([
      "Not found, so left out: a.png, same.png, gone.png.",
      "Left out: b.svg, fake.png, report.docx. Evidence can be pictures (PNG, JPEG, GIF, WebP) and PDFs up to 25 MB, and text files such as .txt, .html, .py and .har and network captures up to 10 MB. Pictures in the text can be 15 MB.",
      "A picture is on another site, so it became a link.",
    ]);
    expect(findings[0]!.evidence.map((e) => e.body)).toEqual(["kept"]);
    expect(findings[0]!.files.size).toBe(0);
  });

  it("takes other files as evidence when they are what their name says", async () => {
    const { findings, notes } = await findFindings([
      file("one.md", F("One", "![A](page.html)\n## Evidence\n[The page](poc/page.html)\n[The script](poc/run.py)\n[The session](session.har)\n[Not a page](fake.html)\n[Program](tool.exe)\n[Not here](gone.log)")),
      file("poc/page.html", "<script>alert(1)</script>"),
      file("poc/run.py", "print(1)"),
      file("session.har", '{"log": {}}'),
      file("fake.html", Buffer.from("MZ\0\0")),
      file("tool.exe", "MZ"),
    ]);
    expect(findings[0]!.evidence.map((e) => [e.kind, e.caption, e.file])).toEqual([["file", "The page", "poc/page.html"], ["file", "The script", "poc/run.py"], ["file", "The session", "session.har"]]);
    expect(findings[0]!.warnings).toEqual(["Not found, so left out: gone.log.", expect.stringMatching(/^Left out: page\.html, fake\.html, tool\.exe\. Evidence can be /)]);
    // The HAR is JSON, but not an export that somebody meant to import.
    expect(notes).toEqual([]);
    expect((await findFindings([file("a.md", F("A")), file("other.json", '{"a": 1}')])).notes).toEqual(["other.json isn't from SysReptor or Ghostwriter, so it wasn't read."]);
  });

  it("takes pictures that are in the text itself, and files in UTF-16", async () => {
    const text = F("Blåbær", `![A](data:image/png;base64,${PNG.toString("base64")})`);
    const { findings } = await findFindings([{ path: "a.md", file: new File([new Uint8Array(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")]))], "a.md") }]);
    expect(findings[0]).toMatchObject({ title: "Blåbær", warnings: [] });
    expect([...findings[0]!.files.values()][0]).toMatchObject({ name: "picture.png", type: "image/png", size: PNG.length });
  });

  it("reads only the findings of an export, in the order of their numbers", async () => {
    const { findings, notes } = await findFindings([file("x/README.md", "# Overview"), file("x/report.md", "# Report"), file("x/findings/F-10.md", F("Ten")), file("x/findings/F-2.md", F("Two"))]);
    expect(findings.map((f) => f.title)).toEqual(["Two", "Ten"]);
    expect(notes).toEqual(["Only the files in the findings folder were read. Left out: x/README.md, x/report.md."]);
  });

  it("says why there is nothing to import", async () => {
    await expect(findFindings([file("a.docx")])).rejects.toThrow("There is nothing in there that Flawtrail can read.");
    await expect(findFindings([file("a.md", " \n")])).rejects.toThrow("a.md is empty.");
    expect(chosenFiles([{ name: "a.md", webkitRelativePath: "n/a.md" }, { name: "b.md", webkitRelativePath: "n/.git/b.md" }] as unknown as FileList).map((f) => f.path)).toEqual(["n/a.md"]);
  });
});

describe("a ZIP", () => {
  it("is read with its pictures, also inside another ZIP", async () => {
    const inner = pack({ "a.md": F("One", "![A](img/a.png)"), "img/a.png": PNG, "__MACOSX/._a.md": "junk", "tool.exe": "junk", "../../evil.html": "<b>" });
    const outer = pack({ "part 1.zip": Buffer.from(await inner.arrayBuffer()) });
    const { findings } = await findFindings([{ path: "export.zip", file: outer }]);
    expect(findings[0]).toMatchObject({ title: "One", from: "a.md", warnings: [] });
    expect([...findings[0]!.files.keys()]).toEqual(["img/a.png"]);
  });

  it("is refused when it is damaged, locked or a trap", async () => {
    const open = (b: Buffer) => unzip(new Blob([new Uint8Array(b)]), "x.zip");
    const good = zip([{ path: "a.md", data: Buffer.from("a".repeat(10_000)) }]);
    expect(await (await open(good))[0]!.file.text()).toBe("a".repeat(10_000));
    await expect(open(Buffer.from("not a zip"))).rejects.toThrow("couldn't be opened");
    await expect(open(good.subarray(20))).rejects.toThrow("couldn't be opened");

    const list = good.indexOf(Buffer.from("PK\x01\x02", "latin1"));
    const change = (at: number, value: number, bits: 16 | 32) => {
      const b = Buffer.from(good);
      b[`writeUInt${bits}LE`](value, list + at);
      return b;
    };
    await expect(open(change(8, 1, 16))).rejects.toThrow("has a password");
    await expect(open(change(10, 99, 16))).rejects.toThrow("couldn't be opened");
    // It says it is small and isn't, or says it is enormous.
    await expect(open(change(24, 100, 32))).rejects.toThrow("couldn't be opened");
    await expect(open(change(24, 0xfffffff0, 32))).rejects.toThrow("larger than 1 GB");
    await expect(open(change(42, 0xfffffff0, 32))).rejects.toThrow("couldn't be opened");
  });

  it("stops unpacking as soon as a file is larger than it said", async () => {
    const bomb = deflateRawSync(Buffer.alloc(200 * 1024 * 1024));
    const b = zip([{ path: "a.md", data: Buffer.from("x".repeat(2000)) }]);
    const list = b.indexOf(Buffer.from("PK\x01\x02", "latin1"));
    const head = Buffer.from(b.subarray(0, 34));
    const entry = Buffer.from(b.subarray(list));
    entry.writeUInt32LE(bomb.length, 20);
    entry.writeUInt32LE(head.length + bomb.length, entry.length - 6);
    const before = performance.now();
    await expect(unzip(new Blob([head, new Uint8Array(bomb), entry]), "x.zip")).rejects.toThrow("couldn't be opened");
    expect(performance.now() - before).toBeLessThan(1000);
  });
});

describe("what the editor gets", () => {
  const docs = (md: string) =>
    readFindings(md, "x.md").findings.flatMap((f) => {
      const id = new Map(pictureFiles(f).map((p, i) => [p, `asset${i}`]));
      return NARRATIVE_KEYS.map((k) => placePictures(f[k], (p) => id.get(p) ?? null)).filter((d): d is DocNode => !!d);
    });

  it.each([
    ["the example", EXAMPLE_FINDING],
    ["every kind of text", "# A\n## Steps\n1. one\n   ![](a.png)\n2. two\n   - three\n\n> quote\n> ![](b.png)\n\n> ![](c.png)\n\n| a | b |\n|---|---|\n| `x\\|y` | **z** |\n\n---\n\n##### Deep\n\n###### Deeper\n\n**`both`** ~~gone~~ [**l**](https://a.example) <https://b.example> ![](d.png)\n```js\nx\n```\n- [ ] task\n-\n\nline  \nbreak\\\nagain\n\n#\n\n> \n"],
    ["odd text", "# A\n## Impact\n****\n****bold****\n[]()\n![]()\n| |\n|-|\n```\n```\n``\n~~~~\n* \n1.\n>\n> >\n<!-- -->\n\u0000\u200b"],
    ["nothing but a picture", "# A\n## Impact\n> ![](a.png)\n\n1. ![](b.png)"],
  ])("is a valid document for %s", (_, md) => {
    const all = docs(md);
    expect(all.length).toBeGreaterThan(0);
    for (const d of all) expect(() => normalizeDocument(d)).not.toThrow();
  });

  it("is a valid document when pictures are left out", () => {
    for (const f of readFindings("# A\n## Impact\n> ![](a.png)\n\n1. ![](b.png)\n\ntext", "x.md").findings) expect(normalizeDocument(placePictures(f.impact, () => null)!)).toBeTruthy();
  });
});

describe("the example and exports", () => {
  it("is read without a warning", () => {
    const { findings, leftover } = readFindings(EXAMPLE_FINDING, "example.md");
    expect(leftover).toBe(false);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ title: "Any customer can read another customer's orders", severity: "high", cwe: "639", owasp: "API1:2023", affected: ["GET /api/v2/orders/{id}"], tags: ["api", "idor"], warnings: [], evidence: [{ kind: "http", caption: "The order of customer B" }] });
    expect(NARRATIVE_KEYS.every((k) => findings[0]![k])).toBe(true);
  });

  it("is written by one Flawtrail and read by another", async () => {
    const [f] = readFindings(EXAMPLE_FINDING, "example.md").findings;
    const evidence = [...f!.evidence, { kind: "image" as const, caption: "The order", request: "", response: "", body: "", file: "../evidence/F01-2.png", internal: true }];
    const text = writeFinding({ ...f!, ref: "PT-26-014-F01", evidence });
    const { findings, notes } = await findFindings([{ path: "all.zip", file: pack({ "findings/PT-26-014-F01.md": text, "evidence/F01-2.png": PNG }) }]);
    expect(notes).toEqual([]);
    const { files, ...same } = findings[0]!;
    expect(same).toEqual({ ...f, evidence, id: 0, from: "findings/PT-26-014-F01.md", project: 0, category: "", language: null, missing: [] });
    expect([...files.keys()]).toEqual(["../evidence/F01-2.png"]);
  });

  // The Markdown export plugin writes for people, with only what was released.
  it("reads what the Markdown export plugin writes", () => {
    const finding = {
      id: "f1", ref: "PT-26-014-F07", title: "Orders of *other* customers", severity: "high", cvss: { vector: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N", score: 6.5 }, cwe: "639", owasp: "API1:2023", status: "open",
      engagement: { code: "PT-26-014" }, system: { name: "Portal" }, affected: ["GET /orders/{id}", "a|b"], tags: ["idor"], ticket: "SHOP-1", releasedAt: "2026-02-20T12:00:00.000Z", dueAt: null, updatedAt: "2026-02-20T12:00:00.000Z", url: "https://flawtrail.example/findings/f1",
      description: "It is **there**.\n\n## Why\n\nNo check.", impact: "All orders.", steps: "1. Go", recommendation: "Check.", riskReason: "", riskUntil: null, references: ["https://a.example/x_(y)"],
      evidence: [{ id: "e1", kind: "http", caption: "An order", request: "GET /1 HTTP/1.1", response: "HTTP/1.1 200 OK", text: "", fileName: null }, { id: "e2", kind: "image", caption: "Shown", request: "", response: "", text: "", fileName: "order 1.png" }],
    } as unknown as Finding;
    const own = `${properties(finding)}\n\n${writeUp(finding, 1, { path: "../evidence/", name: "PT-26-014-F07" })}`;
    const inOne = ["# PT-26-014: Customer portal\n\n## Findings\n\n| Number | Title |\n| --- | --- |\n| F07 | Orders |\n", writeUp(finding, 2), writeUp({ ...finding, title: "Second" }, 2)].join("\n");
    for (const [md, count] of [[own, 1], [inOne, 2]] as const) {
      const { findings } = readFindings(md, "x.md");
      expect(findings).toHaveLength(count);
      expect(findings[0]).toMatchObject({ title: "Orders of *other* customers", severity: "high", cvssVector: finding.cvss!.vector, affected: finding.affected, references: finding.references, warnings: [] });
      expect(findings[0]!.evidence[0]).toMatchObject({ kind: "http", caption: "An order", request: "GET /1 HTTP/1.1", response: "HTTP/1.1 200 OK" });
    }
    expect(readFindings(own, "x.md").findings[0]).toMatchObject({ cwe: "639", owasp: "API1:2023", system: "Portal", tags: ["idor"], evidence: [{}, { kind: "image", caption: "Shown", file: "../evidence/PT-26-014-F07-order-1.png" }] });
  });
});
