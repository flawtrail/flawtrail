import { describe, expect, it } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { detectLanguage } from "../src/detect";
import { highlightCode } from "../src/highlight";
import { CODE_LANGUAGES, lowlight } from "../src/lowlight";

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
  });
});

describe("code in no language", () => {
  it.each([
    ["http", "HTTP/2 200"],
    ["http", HTTP],
    ["bash", "UA='Mozilla/5.0 (compatible; tester)'\nJ=cookies.txt\n\n# 1. Make a draft\nD1=$(curl -s -b $J -A \"$UA\" -X POST https://shop.example/api/item | jq -r .id)"],
    ["bash", "# Read somebody else's invoice\ncurl -i https://shop.example/api/invoices/2"],
    ["bash", "nmap -sV -p- 10.20.3.14"],
    ["shell", "$ ffuf -u https://shop.example/FUZZ -w words.txt\nadmin   [Status: 200, Size: 1234]"],
    ["shell", "robin@laptop:~/test$ id\nuid=1000(robin)"],
    ["json", '{"amount": 100, "currency": "NOK"}'],
    ["json", '[{"id": 1}, {"id": 2, …'],
    ["xml", '<!doctype html>\n<html><body><form method="POST"></form></body></html>'],
    ["xml", '<a href="https://shop.example">Shop</a>'],
    ["sql", "SELECT id, email\nFROM users WHERE id = 2"],
    ["python", "import requests\n\nfor i in range(100):\n    print(requests.get(f'https://shop.example/invoice/{i}').status_code)"],
    ["javascript", "fetch('/api/me').then((r) => r.json()).then(console.log)"],
    ["java", "public class Hello {\n  public static void main(String[] args) {}\n}"],
    ["go", 'package main\n\nimport "fmt"\n'],
    ["diff", "--- a/pay.ts\n+++ b/pay.ts\n@@ -1 +1 @@\n-const a = 1\n+const a = 2"],
    ["yaml", 'services:\n  web:\n    image: nginx\n'],
  ])("takes %s for what it is", (language, code) => {
    expect(detectLanguage(code)).toBe(language);
    expect(lowlight.registered(language)).toBe(true);
  });
  it.each([
    ["a sentence", "Select a customer from the list, and update the amount.\nNothing was changed for the test."],
    ["what a scanner wrote", "Nmap scan report for 10.20.3.14\nHost is up (0.0012s latency).\nPORT     STATE SERVICE\n6379/tcp open  redis"],
    ["a list of files", "drwxr-xr-x  5 root root 4096 Dec  1 10:00 .\n-rw-r--r--  1 root root  220 Dec  1 10:00 backup.sql"],
    ["headers", "Host: shop.example\nCookie: session=…"],
    ["an address", "https://shop.example/redirect?to=https://other.example"],
    ["a stack trace", 'Traceback (most recent call last):\n  File "/app/main.py", line 12, in <module>'],
    ["nothing", ""],
  ])("leaves %s plain", (_, code) => expect(detectLanguage(code)).toBeNull());
  it("is quick about long and odd ones", () => {
    const start = performance.now();
    for (const code of ["\n".repeat(1e6), "a".repeat(1e6), "a@".repeat(5e5), "a:\n".repeat(3e5), "select ".repeat(1e5), "\t".repeat(1e6)]) detectLanguage(code);
    expect(performance.now() - start).toBeLessThan(1000);
  });
  it("looks the same in the report as in the editor", async () => {
    const report = (code: string, language: string | null) => renderToString(createSSRApp({ render: () => h("code", highlightCode(code, language)) }));
    const code = 'D1=$(curl -s "$URL")';
    const editor = lowlight.highlightAuto(code) as Node;
    expect(spans(editor).length).toBeGreaterThan(0);
    for (const language of [null, "", "bash", "a-language-nobody-has"]) expect(await report(code, language), String(language)).toBe(await report(code, "bash"));
    expect(await report(code, "bash")).toContain("hljs-");
    // Somebody chose to leave it alone.
    expect(await report(code, "plaintext")).not.toContain("hljs-");
  });
});
