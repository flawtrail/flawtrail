import { NARRATIVE_KEYS, placePictures, type FileFinding } from "@flawtrail/core";
import { normalizeDocument } from "@flawtrail/editor/collab";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { ghostwriterLibrary, ghostwriterReport, sysreptorProject, sysreptorTemplate } from "../../../packages/core/test/tool-exports";
import { kindOf, untar, type FoundFile } from "../app/utils/archives";
import { findFindings as readThem } from "../app/utils/finding-files";
import { findingTemplateSchema } from "../server/utils/library-templates";
import { PDF, paxLine, png, projectFiles, reportFiles, tar, tarGz, tarHeader, templateFiles, zipOf } from "./tool-files";

const findFindings = (files: Parameters<typeof readThem>[0], into: "engagement" | "library" = "engagement") => readThem(files, into, ["en", "nb"]);

// Exports of SysReptor and Ghostwriter, from the file somebody chooses to what
// the import dialog shows and sends.

const file = (path: string, data: string | Buffer): FoundFile => ({ path, file: new File([new Uint8Array(Buffer.from(data))], path.split("/").pop()!) });
const json = (o: object) => JSON.stringify(o);
const pictures = (f: { files: Map<string, File> }) => [...f.files.values()].map((x) => x.name);
/** As the server checks it. */
function expectValid(f: FileFinding) {
  for (const k of NARRATIVE_KEYS) expect(() => normalizeDocument(placePictures(f[k], () => "asset"))).not.toThrow();
}

describe("a SysReptor project", () => {
  it("comes in with its pictures and files, whatever the file is called", async () => {
    for (const name of ["export.tar.gz", "download", "export.zip.txt"]) {
      const r = await findFindings([file(name, tarGz(projectFiles()))]);
      expect(r.projects).toEqual([{ label: "SysReptor project export", name: "Customer portal 2025", count: 2, notes: ["Only findings are imported. Left out: the rest of the report and 1 note."] }]);
      expect(r.notes).toEqual([]);
      expect(r.findings.map((f) => f.title)).toEqual(["Any customer can read another customer's meter readings", "Session cookie without Secure"]);
      expect(r.findings[0]).toMatchObject({ from: "SysReptor, Customer portal 2025", missing: [], warnings: [] });
      expect(pictures(r.findings[0]!)).toEqual(["readings of b.png", "proof.png", "requests.pdf"]);
      expect(r.findings[0]!.evidence).toMatchObject([{ kind: "file", caption: "the log" }]);
      r.findings.forEach(expectValid);
    }
  });

  it("is read from a plain tar, an unpacked folder or the JSON alone", async () => {
    expect((await findFindings([file("a.tar", tar(projectFiles()))])).findings[0]!.missing).toEqual([]);
    const folder = Object.entries(projectFiles()).map(([path, data]) => file(`old/${path}`, Buffer.isBuffer(data) ? data : json(data as object)));
    expect((await findFindings(folder)).findings[0]!.missing).toEqual([]);
    const alone = await findFindings([file("x.json", json(sysreptorProject()))]);
    expect(alone.findings[0]!.missing).toEqual(["readings of b.png", "proof.png", "requests.pdf"]);
    expect(alone.findings[0]!.evidence).toEqual([]);
    // Added by hand, they are found by their names.
    const added = await findFindings([file("x.json", json(sysreptorProject())), file("Readings of B.png", png()), file("other.png", png())]);
    expect(added.findings[0]!.missing).toEqual(["proof.png", "requests.pdf"]);
  });

  it("keeps the projects of one archive apart, their pictures too", async () => {
    const other = "77777777-7d0b-4a53-9a57-1f1d7c0f2b11";
    const second = { ...projectFiles(sysreptorProject({ id: other, name: "Mobile app 2024" }), other) };
    delete second[`${other}-images/proof.png`];
    const r = await findFindings([file("two.tar.gz", tarGz({ ...projectFiles(), ...second }))]);
    expect(r.projects.map((p) => [p.name, p.count])).toEqual([["Customer portal 2025", 2], ["Mobile app 2024", 2]]);
    expect(r.findings.map((f) => f.project)).toEqual([0, 0, 1, 1]);
    // The first project has a picture with this name. It isn't this one's.
    expect(r.findings[2]!.missing).toEqual(["proof.png"]);
  });
});

describe("a Ghostwriter report", () => {
  it("comes in from its archive, with text evidence in the text", async () => {
    const r = await findFindings([file("report.zip", zipOf(reportFiles()))]);
    expect(r.projects).toMatchObject([{ label: "Ghostwriter report", name: "Nordlys Energi internal test", count: 2 }]);
    expect(r.projects[0]!.notes).toContain("“Severe” was read as Critical.");
    const [first] = r.findings;
    expect(first).toMatchObject({ severity: "critical", from: "Ghostwriter, Nordlys Energi internal test", missing: [], warnings: [] });
    expect(pictures(first!)).toEqual(["cracked.png"]);
    expect(json(first!.steps)).toContain("443/tcp open");
    r.findings.forEach(expectValid);
  });

  it("says what is missing when there is only the JSON, and takes it by hand", async () => {
    const report = file("report.json", json(ghostwriterReport()));
    const r = await findFindings([report]);
    expect(r.findings[0]!.missing).toEqual(["cracked.png", "nmap.txt"]);
    expect(r.hint).toContain("archive (ZIP)");
    const added = await findFindings([report, file("cracked.png", png()), file("nmap.txt", "22/tcp open")]);
    expect(added.findings[0]).toMatchObject({ missing: [], warnings: [] });
    expect(json(added.findings[0]!.steps)).toContain("22/tcp open");
  });
});

describe("a library", () => {
  it("takes templates with their translations and pictures", async () => {
    const other = { ...sysreptorTemplate({ id: "11111111-55aa-4b0f-9f0e-2a1c3b4d5e6f" }) };
    const r = await findFindings([file("templates.tar.gz", tarGz({ ...templateFiles(), ...templateFiles(other, "11111111-55aa-4b0f-9f0e-2a1c3b4d5e6f") }))], "library");
    expect(r.projects).toMatchObject([{ label: "SysReptor finding templates", name: "", count: 4 }]);
    expect(r.findings.map((f) => [f.title, f.language])).toEqual([["Weak TLS configuration", "en"], ["Svak TLS-konfigurasjon", "nb"], ["Weak TLS configuration", "en"], ["Svak TLS-konfigurasjon", "nb"]]);
    expect(pictures(r.findings[0]!)).toEqual(["scan.png"]);
  });

  it("takes Ghostwriter's CSV with any separator, and what Excel makes of it", async () => {
    for (const [name, data] of [["library.csv", ghostwriterLibrary()], ["library.csv", ghostwriterLibrary(";")], ["finding_library", ghostwriterLibrary("\t")]] as const) {
      const r = await findFindings([file(name, data)], "library");
      expect(r.projects).toMatchObject([{ label: "Ghostwriter finding library", name: "", count: 2 }]);
      expect(r.findings.map((f) => [f.title, f.category])).toEqual([['Reflected "XSS"', "Web"], ["LLMNR is on", "Network"]]);
    }
    const ansi = Buffer.from(ghostwriterLibrary(";").replace("\uFEFF", "").replace("LLMNR", "Blåbær"), "latin1");
    expect((await findFindings([file("library.csv", ansi)], "library")).findings[1]!.title).toBe("Blåbær is on");
  });

  it("takes our own Markdown, without what a template can't have", async () => {
    const r = await findFindings([file("a.md", "# IDOR\nSeverity: high\nAffected: a.example\n## Description\nx\n## Evidence\n```\ny\n```")], "library");
    expect(r.findings[0]).toMatchObject({ title: "IDOR", affected: [], evidence: [], warnings: ["A template can't have 1 target or 1 piece of evidence, so that is left out."] });
  });

  it("gives what the server takes", async () => {
    const all = [...(await findFindings([file("t.tar.gz", tarGz(templateFiles()))], "library")).findings, ...(await findFindings([file("l.csv", ghostwriterLibrary())], "library")).findings];
    for (const f of all) {
      const { title, severity, cvssVector, cwe, owasp, references, tags } = f;
      const r = findingTemplateSchema.safeParse({ title, severity, cvssVector, cwe, owasp, references, tags, category: f.category || "Web", language: f.language ?? "en", description: placePictures(f.description, () => "asset") });
      expect(r.error?.issues).toBeUndefined();
    }
  });
});

describe("the wrong place or the wrong file", () => {
  it("says where to go instead", async () => {
    await expect(findFindings([file("t.tar.gz", tarGz(templateFiles()))])).rejects.toThrow("Import them under Library → Finding templates.");
    await expect(findFindings([file("l.csv", ghostwriterLibrary())])).rejects.toThrow("Import them under Library → Finding templates.");
    await expect(findFindings([file("p.tar.gz", tarGz(projectFiles()))], "library")).rejects.toThrow("open the engagement they are for");
    await expect(findFindings([file("r.json", json(ghostwriterReport()))], "library")).rejects.toThrow("open the engagement they are for");
    const mixed = await findFindings([file("a.tar.gz", tarGz(projectFiles())), file("b.tar.gz", tarGz(templateFiles()))]);
    expect(mixed.findings).toHaveLength(2);
    expect(mixed.notes).toContain("Only findings are read here. Templates are imported under Library → Finding templates.");
  });

  it("explains itself about anything else", async () => {
    const tries: [string, string | Buffer, string][] = [
      ["other.json", "{}", "other.json isn't from SysReptor or Ghostwriter"],
      ["other.csv", "a,b\n1,2", "other.csv isn't from SysReptor or Ghostwriter"],
      ["cut.json", json(sysreptorProject()).slice(0, 500), "The file is damaged or cut off"],
      ["empty.json", json(sysreptorProject({ findings: [] })), "but there are no findings in it"],
      ["design.tar.gz", tarGz({ "x.json": { format: "projecttypes/v2", id: "x", name: "Design" } }), "design"],
      ["photo.png", png(4, 4), "nothing in there that Flawtrail can read"],
      ["empty.tar.gz", gzipSync(Buffer.alloc(10240)), "is empty, or isn't an archive"],
      ["text.gz", gzipSync("hello"), "is empty, or isn't an archive"],
      ["text2.gz", gzipSync("hello".repeat(500)), "isn't an archive Flawtrail can open"],
      ["empty", "", "nothing in there that Flawtrail can read"],
    ];
    for (const [name, data, says] of tries) await expect(findFindings([file(name, data)]), name).rejects.toThrow(says);
  });
});

describe("a tar", () => {
  const open = (data: Buffer, gzip = false) => untar(new Blob([new Uint8Array(data)]), "x.tar", gzip);
  const names = async (data: Buffer) => (await open(data)).map((f) => f.path);

  it("has long names and names in any language", async () => {
    const long = `${"a".repeat(120)}/${"b".repeat(90)}.png`;
    expect(await names(tar({ [long]: png(1, 1), "bilder/blåbær 🫐.png": png(1, 1), "x-images/no ending": "x" }))).toEqual([long, "bilder/blåbær 🫐.png", "x-images/no ending"]);
    // The way GNU tar and the older ustar do it.
    const gnu = Buffer.concat([tarHeader("././@LongLink", long.length + 1, "L"), Buffer.concat([Buffer.from(`${long}\0`), Buffer.alloc(1024 - (((long.length + 1) % 512) + 512))]), tarHeader("cut.png", 0), Buffer.alloc(1024)]);
    expect(await names(gnu)).toEqual([long]);
    expect(await names(Buffer.concat([tarHeader("b.png", 0, "0", "folder/deep"), Buffer.alloc(1024)]))).toEqual(["folder/deep/b.png"]);
  });

  it("gives only files, and none that point outside", async () => {
    const parts = [tarHeader("dir/", 0, "5"), tarHeader("link.md", 0, "2"), tarHeader("hard.md", 0, "1"), tarHeader("dev.md", 0, "3"), tarHeader("/etc/a.md", 0), tarHeader("../../b.md", 0), tarHeader("c.exe", 0), tarHeader("__MACOSX/d.md", 0)];
    expect(await names(Buffer.concat([...parts, Buffer.alloc(1024)]))).toEqual(["etc/a.md"]);
  });

  it("is refused when it is cut off, damaged or a trap", async () => {
    const whole = tar(projectFiles());
    await expect(open(whole.subarray(0, 3000))).rejects.toThrow("damaged or cut off");
    await expect(open(gzipSync(whole).subarray(0, 900), true)).rejects.toThrow("damaged or cut off");
    const flipped = Buffer.from(whole);
    flipped[512 * Math.ceil(json(sysreptorProject()).length / 512 + 1) + 3]! ^= 0xff;
    await expect(open(flipped)).rejects.toThrow("damaged or cut off");
    await expect(open(Buffer.concat([tarHeader("a.md", 6_000_000_000), Buffer.alloc(512)]))).rejects.toThrow("larger than 1 GB unpacked");
    await expect(open(Buffer.concat([tarHeader("p", 500_000, "x"), Buffer.alloc(500_224)]))).rejects.toThrow("damaged or cut off");
    const lied = Buffer.from(paxLine("size", "99999999999999999999"));
    expect(await names(Buffer.concat([tarHeader("p", lied.length, "x"), lied, Buffer.alloc(512 - lied.length), tarHeader("a.md", 0), Buffer.alloc(1024)]))).toEqual(["a.md"]);
  });

  it("stops a bomb early, and passes over what is too large", async () => {
    // 1.2 GB of nothing, packed with gzip into one MB.
    const zeros = Buffer.alloc(16 * 1024 * 1024);
    const { createGzip } = await import("node:zlib");
    const pack = createGzip();
    const packed: Buffer[] = [];
    pack.on("data", (d: Buffer) => packed.push(d));
    pack.write(tarHeader("big.bin", 1_200_000_000));
    for (let i = 0; i < 75; i++) if (!pack.write(zeros)) await new Promise((r) => pack.once("drain", r));
    await new Promise((r) => pack.end(() => r(null)));
    const started = Date.now();
    await expect(open(Buffer.concat(packed), true)).rejects.toThrow("larger than 1 GB unpacked");
    expect(Date.now() - started).toBeLessThan(5000);

    const many = Buffer.concat([...Array.from({ length: 5002 }, (_, i) => tarHeader(`${i}.exe`, 0)), Buffer.alloc(1024)]);
    await expect(open(many)).rejects.toThrow("more than 5000 files");

    const large = Buffer.concat([tarHeader("large.png", 101 * 1024 * 1024), Buffer.alloc(101 * 1024 * 1024), tarHeader("a.md", 6), Buffer.from("# Here"), Buffer.alloc(506 + 1024)]);
    const r = await findFindings([file("l.tar", large)]);
    expect(r.findings.map((f) => f.title)).toEqual(["Here"]);
    expect(r.notes).toEqual(["Larger than 100 MB, so not read: large.png."]);
  }, 30_000);

  it("only opens archives in archives twice", async () => {
    let data = tarGz({ "a.md": "# Deep" });
    data = tarGz({ "in.tar.gz": data });
    expect((await findFindings([file("x.tar.gz", data)])).findings[0]!.title).toBe("Deep");
    data = tarGz({ "in2.tar.gz": data });
    await expect(findFindings([file("x.tar.gz", data)])).rejects.toThrow("nothing in there");
  });

  it("is told from other files by its content", async () => {
    const kind = (name: string, data: string | Buffer) => kindOf(file(name, data));
    expect(await kind("x", tar({ "a.md": "x" }))).toBe("tar");
    expect(await kind("x.tar", "not one")).toBe("text");
    expect(await kind("x", zipOf({ "a.md": "x" }))).toBe("zip");
    expect(await kind("x.docx", zipOf({ "a.md": "x" }))).toBe("text");
    expect(await kind("x.txt", "\uFEFF \n{")).toBe("json");
    expect(await kind("x.csv", "a")).toBe("csv");
  });
});

describe("files that aren't what they seem", () => {
  // The same every time, so a failure can be looked at again.
  function random(seed: number) {
    return () => ((seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 2 ** 32;
  }

  it("end in findings or in a sentence, never in something else", async () => {
    const next = random(7);
    const originals: [string, Buffer][] = [
      ["a.tar", tar({ ...projectFiles(), ...templateFiles() })],
      ["a.tar.gz", tarGz(projectFiles())],
      ["a.zip", zipOf(reportFiles())],
      ["a.json", Buffer.from(json(ghostwriterReport()))],
      ["a.csv", Buffer.from(ghostwriterLibrary())],
    ];
    let read = 0;
    for (let i = 0; i < 400; i++) {
      const [name, whole] = originals[i % originals.length]!;
      const data = Buffer.from(next() < 0.3 ? whole.subarray(0, Math.floor(next() * whole.length)) : whole);
      for (let n = Math.floor(next() * 6); n > 0 && data.length; n--) data[Math.floor(next() * data.length)] = Math.floor(next() * 256);
      for (const into of ["engagement", "library"] as const) {
        try {
          const r = await findFindings([file(name, data)], into);
          expect(r.findings.length).toBeGreaterThan(0);
          r.findings.forEach(expectValid);
          read++;
        } catch (e) {
          expect((e as Error).message, `${name} ${i}`).toMatch(/^[A-Z\w].{10,}\.$/s);
          expect((e as Error).message, `${name} ${i}`).not.toMatch(/undefined|null|\bis not\b|Cannot|reading '/);
        }
      }
    }
    expect(read).toBeGreaterThan(50);
  }, 60_000);

  it("uses a PDF as evidence, not as a picture in the text", async () => {
    const files = { ...projectFiles(), "5e1f2c84-7d0b-4a53-9a57-1f1d7c0f2b11-images/proof.png": PDF };
    const r = await findFindings([file("a.tar", tar(files))]);
    expect(r.findings[0]!.warnings).toEqual(["Left out: proof.png. Evidence can be pictures (PNG, JPEG, GIF, WebP) and PDFs up to 25 MB, and text files such as .txt, .html, .py and .har and network captures up to 10 MB. Pictures in the text can be 15 MB."]);
  });
});
