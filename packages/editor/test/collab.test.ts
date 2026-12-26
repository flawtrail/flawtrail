import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { SAMPLE_DOCUMENT, build, docPlainText } from "@flawtrail/core";
import { FRAGMENT, documentHash, fragmentToJson, isValidDocument, jsonToYDoc, normalizeDocument, writeJsonToFragment } from "../src/collab";

describe("document ⇄ Yjs", () => {
  it("round-trips the sample document without losing content", () => {
    const norm = normalizeDocument(SAMPLE_DOCUMENT);
    const ydoc = jsonToYDoc(norm);
    const back = fragmentToJson(ydoc.getXmlFragment(FRAGMENT));
    expect(back).toEqual(norm);
    expect(docPlainText(back)).toBe(docPlainText(SAMPLE_DOCUMENT));
  });

  it("keeps component props, figure attrs and comment marks", () => {
    const doc = build.doc(
      build.cmp("metric", { label: "Revenue", value: "48.2", unit: " MNOK" }),
      build.p("See ", { type: "text", text: "this", marks: [{ type: "comment", attrs: { threadId: "t1" } }] }, " and ", build.icmp("status", { status: "done" })),
      build.figure({ src: "/x.png", caption: "Map", width: 60, align: "right" }),
      build.pageBreak(),
      build.callout("warning", build.p("Careful")),
    );
    const back = fragmentToJson(jsonToYDoc(normalizeDocument(doc)).getXmlFragment(FRAGMENT));
    const types = back.content!.map((n) => n.type);
    expect(types).toEqual(["componentBlock", "paragraph", "figure", "pageBreak", "callout"]);
    expect(back.content![0]!.attrs!.props).toEqual({ label: "Revenue", value: "48.2", unit: " MNOK" });
    expect(back.content![2]!.attrs).toMatchObject({ caption: "Map", width: 60, align: "right" });
    const marks = back.content![1]!.content![1]!.marks!;
    expect(marks[0]).toEqual({ type: "comment", attrs: { threadId: "t1" } });
    expect(back.content![1]!.content![3]!.type).toBe("componentInline");
  });

  it("applies a second write as a diff and syncs between two docs", () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    a.on("update", (u: Uint8Array) => Y.applyUpdate(b, u));
    writeJsonToFragment(a.getXmlFragment(FRAGMENT), normalizeDocument(build.doc(build.p("One"))));
    writeJsonToFragment(a.getXmlFragment(FRAGMENT), normalizeDocument(build.doc(build.p("One"), build.p("Two"))));
    expect(docPlainText(fragmentToJson(b.getXmlFragment(FRAGMENT)))).toContain("Two");
  });

  it("rejects documents that do not fit the schema", () => {
    expect(isValidDocument({ type: "doc", content: [{ type: "script", content: [] }] }).ok).toBe(false);
    expect(isValidDocument({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "ok" }] }] }).ok).toBe(true);
  });

  it("fingerprints content", () => {
    expect(documentHash(build.doc(build.p("a")))).not.toBe(documentHash(build.doc(build.p("b"))));
  });
});
