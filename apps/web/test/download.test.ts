import { describe, expect, it } from "vitest";
import { contentDisposition } from "../server/utils/download";

describe("the name of a download", () => {
  it("keeps its letters, with a plain one for older programs", () => {
    expect(contentDisposition("PT-26-011 Kundeportal på nett.docx")).toBe(`attachment; filename="PT-26-011 Kundeportal p_ nett.docx"; filename*=UTF-8''PT-26-011%20Kundeportal%20p%C3%A5%20nett.docx`);
    expect(contentDisposition("proof.png", "inline")).toMatch(/^inline; /);
  });

  it("can't end the header, add to it or name a file type of its own", () => {
    for (const name of ['a"; filename="b.exe', "a\r\nSet-Cookie: x=1.docx", "a\\\" .docx", "a%22.docx", "a'b(c)*.docx", "half \ud800.docx", "null\0.docx"]) {
      const header = contentDisposition(name);
      expect(header, name).toMatch(/^attachment; filename="[^"\\%\r\n\0]*"; filename\*=UTF-8''[\w.~!%-]*$/);
      expect(() => new Headers({ "Content-Disposition": header })).not.toThrow();
    }
  });
});
