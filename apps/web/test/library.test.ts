import { describe, expect, it } from "vitest";
import { docContentSchema } from "../server/utils/library";

// What somebody sends as the text of a snippet is put into other people's
// findings and shown in their browser.
describe("the text of a snippet", () => {
  const doc = (...content: unknown[]) => ({ type: "doc", content });
  const text = (value: unknown) => ({ type: "paragraph", content: [{ type: "text", text: value }] });

  it("is what the editor can make", () => {
    const good = doc({ type: "heading", attrs: { level: 2, textAlign: "left" }, content: [{ type: "text", text: "Steps" }] }, text("Open the page."));
    expect(docContentSchema.parse(good)).toMatchObject(good);
  });

  it.each<[string, unknown]>([
    ["an object in place of text", doc(text({ __v_isVNode: true, type: "img", props: { src: "x", onerror: "alert(1)" } }))],
    ["text outside a paragraph", doc({ type: "text", text: "x" })],
    ["a block nobody knows", doc({ type: "script", content: [] })],
    ["another kind of document", { type: "paragraph", content: [] }],
  ])("isn't %s", (_, bad) => {
    expect(docContentSchema.safeParse(bad).success).toBe(false);
  });

  it("brings nothing along that isn't part of it", () => {
    const r = docContentSchema.parse({ ...doc({ ...text("x"), extra: { a: 1 } }), more: "y" });
    expect(JSON.stringify(r)).not.toMatch(/extra|more/);
  });
});
