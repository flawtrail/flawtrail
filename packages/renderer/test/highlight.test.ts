import { describe, expect, it } from "vitest";
import { CODE_LANGUAGES, looksLikeHttp, lowlight } from "../src/lowlight";

const HTTP = 'POST /v2/payments/4f1c/refunds HTTP/1.1\nHost: pay.example\nAuthorization: Bearer mk_test_A…\nContent-Type: application/json\n\n{"amount": 100, "currency": "NOK"}';

type Node = { type: string; value?: string; properties?: { className?: string[] }; children?: Node[] };
const text = (n: Node): string => n.value ?? (n.children ?? []).map(text).join("");
const spans = (n: Node): [string, string][] => (n.children ?? []).flatMap((c) => [...(c.properties?.className ? [[c.properties.className[0]!, text(c)] as [string, string]] : []), ...spans(c)]);

describe("HTTP messages", () => {
  it("colours the start line, headers and body", () => {
    const tree = lowlight.highlight("http", HTTP) as Node;
    expect(text(tree)).toBe(HTTP);
    const s = spans(tree);
    expect(s).toContainEqual(["hljs-keyword", "POST"]);
    expect(s).toContainEqual(["hljs-title", "/v2/payments/4f1c/refunds"]);
    expect(s).toContainEqual(["hljs-attr", "Host"]);
    expect(s).toContainEqual(["hljs-attr", '"amount"']);
    expect(s).toContainEqual(["hljs-number", "100"]);
    expect(spans(lowlight.highlight("http", "HTTP/1.1 201 Created") as Node)).toContainEqual(["hljs-number", "201"]);
  });
  it("is a language to choose, and recognised without being named", () => {
    expect(CODE_LANGUAGES).toContainEqual({ value: "http", label: "HTTP" });
    expect(lowlight.listLanguages()).toContain("http");
    expect(spans(lowlight.highlightAuto(HTTP) as Node)).toContainEqual(["hljs-keyword", "POST"]);
    expect(looksLikeHttp("HTTP/2 200")).toBe(true);
    expect(looksLikeHttp("SELECT a FROM b")).toBe(false);
  });
});
