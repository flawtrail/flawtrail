import { afterEach, describe, expect, it, vi } from "vitest";
import { errorMessage } from "../app/composables/useApi";
import { downloadFrom } from "../app/utils/download";
import { contentDisposition } from "../server/utils/download";

vi.mock("@flawtrail/ui", () => ({ toast: {} }));
afterEach(() => vi.unstubAllGlobals());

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

describe("a download that doesn't work", () => {
  /** An error as $fetch makes them: what is in it can be read, not changed. */
  const answers = (body: string, status: number) => {
    const e = Object.defineProperties(new Error("[POST]"), { data: { get: () => new Blob([body]) }, statusCode: { get: () => status } });
    vi.stubGlobal("$fetch", { raw: () => Promise.reject(e) });
    return downloadFrom("/api/exports", {}).catch((x: unknown) => x);
  };
  it("says what the server said, though the answer was to be a file", async () => {
    const e = await answers(JSON.stringify({ statusCode: 401, statusMessage: "That password isn't right." }), 401);
    expect(errorMessage(e)).toBe("That password isn't right.");
    expect(e).toMatchObject({ statusCode: 401 });
  });
  it("falls back when that can't be read", async () => {
    const e = await answers("<html>Bad gateway</html>", 502);
    expect(errorMessage(e, "Try again.")).toBe("Try again.");
    expect(e).toMatchObject({ statusCode: 502 });
  });
});
