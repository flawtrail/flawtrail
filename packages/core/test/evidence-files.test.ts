import { describe, expect, it } from "vitest";
import { CAPTURE_MIME, EVIDENCE_ACCEPT, TEXT_MIME, endingOf, fileShape, fileSize, isOtherFile, mayBeCalled, otherFile, storedEnding, UNKNOWN_MIME, unknownName } from "@flawtrail/core";

const text = (s: string) => new TextEncoder().encode(s);
const CAPTURE = new Uint8Array([0xd4, 0xc3, 0xb2, 0xa1, 2, 0, 4, 0]);

describe("files that can be evidence", () => {
  it("are text with a name for text, whatever kind of text it is", () => {
    for (const name of ["notes.txt", "csrf.HTML", "poc.py", "run.sh", "run.ps1", "login.http", "session.har", "mail.eml", "dump.sql", "logo.svg", "a.b.c.log"]) expect(otherFile(name, text("<b>æøå</b>\r\n\t\u001b[31mred")), name).toEqual({ mime: TEXT_MIME });
    expect(otherFile("empty.txt", new Uint8Array())).toEqual({ mime: TEXT_MIME });
    const utf16 = new Uint8Array([0xff, 0xfe, ...[..."Blåbær"].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])]);
    expect(otherFile("windows.txt", utf16)).toEqual({ mime: TEXT_MIME });
    expect(otherFile("before-unicode.csv", new Uint8Array([0x62, 0xe5, 0x74]))).toEqual({ mime: TEXT_MIME });
  });

  it("are network captures, by how they start", () => {
    expect(otherFile("login.pcap", CAPTURE)).toEqual({ mime: CAPTURE_MIME });
    expect(otherFile("login.pcapng", new Uint8Array([0x0a, 0x0d, 0x0d, 0x0a]))).toEqual({ mime: CAPTURE_MIME });
    for (const bytes of [text("<html>"), CAPTURE.subarray(0, 3), new Uint8Array()]) expect(otherFile("login.pcap", bytes)).toHaveProperty("why");
  });

  it("are nothing else, by their name or by what is in them", () => {
    for (const name of ["tool.exe", "page.html.exe", "run.bat", "run.cmd", "run.vbs", "page.hta", "link.lnk", "app.jar", "letter.docx", "all.zip", "noending", ".html", "", "a.html ", "a.html/", "a.html\0.exe"]) {
      const said = otherFile(name, text("hello"));
      if (name === ".html") expect(said).toEqual({ mime: TEXT_MIME });
      else expect(said, name).toHaveProperty("why");
    }
    // A program, an archive and a capture that call themselves text.
    for (const bytes of [new Uint8Array([0x4d, 0x5a, 0x90, 0]), new Uint8Array([0x50, 0x4b, 3, 4]), CAPTURE]) expect(otherFile("notes.txt", bytes)).toEqual({ why: "notes.txt isn't a text file, although its name says so." });
    expect(otherFile("notes.txt", new Uint8Array([0xff, 0xfe, 0x00, 0x00]))).toHaveProperty("why");
  });

  it("keep a name that fits, and are stored with an ending of ours", () => {
    expect(mayBeCalled(TEXT_MIME, "other.html")).toBe(true);
    for (const name of ["run.exe", "login.pcap", "noending"]) expect(mayBeCalled(TEXT_MIME, name), name).toBe(false);
    expect(mayBeCalled(CAPTURE_MIME, "a.txt")).toBe(false);
    expect([storedEnding("image/jpeg", "a.png"), storedEnding("application/pdf", ""), storedEnding(TEXT_MIME, "x.PY"), storedEnding(TEXT_MIME, "x.exe"), storedEnding(CAPTURE_MIME, "x")]).toEqual(["jpg", "pdf", "py", "txt", "pcap"]);
    expect(["image/png", "application/pdf", TEXT_MIME, CAPTURE_MIME].map(fileShape)).toEqual(["picture", "pdf", "text", "capture"]);
  });

  it("can be something Flawtrail knows nothing about, by a name that starts nothing", () => {
    for (const name of ["poc.zip", "video.MP4", "notes.txt", "scan.pcap", "letter.docx"]) expect(unknownName(name)).toBe(name);
    expect(["poc.exe", "run.bat", "a.zip.scr", "link.lnk", "disk.iso", "macro.docm", "noending", ""].map(unknownName)).toEqual(["poc.exe.bin", "run.bat.bin", "a.zip.scr.bin", "link.lnk.bin", "disk.iso.bin", "macro.docm.bin", "noending.bin", "file.bin"]);
    expect([mayBeCalled(UNKNOWN_MIME, "a.exe"), mayBeCalled(UNKNOWN_MIME, "a.zip"), storedEnding(UNKNOWN_MIME, "a.zip"), storedEnding(UNKNOWN_MIME, "a.exe"), fileShape(UNKNOWN_MIME)]).toEqual([false, true, "zip", "bin", "unknown"]);
  });

  it("are offered by every file field", () => {
    expect(EVIDENCE_ACCEPT.split(",")).toEqual(expect.arrayContaining(["image/png", "application/pdf", ".html", ".pcapng"]));
    expect(EVIDENCE_ACCEPT).not.toMatch(/exe|\.bat|\.zip/);
    expect([isOtherFile("a.HAR"), isOtherFile("a.png"), endingOf("a.tar.gz")]).toEqual([true, false, "gz"]);
    expect([fileSize(12), fileSize(2048), fileSize(3.2 * 1024 * 1024), fileSize(80 * 1024 ** 3), fileSize(3.6 * 1024 ** 4)]).toEqual(["12 B", "2 KB", "3.2 MB", "80.0 GB", "3.6 TB"]);
  });
});
