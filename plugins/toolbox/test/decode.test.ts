import { deflateRawSync, deflateSync, gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { fromText, toBase64, toHex, toText, type Bytes } from "../src/bytes.ts";
import { guessSteps, MAX_OUTPUT, runSteps, STEPS } from "../src/decode.ts";
import { stopwatch } from "../../../packages/core/test/worked";

const last = async (input: string, ...ids: string[]) => (await runSteps(input, ids)).at(-1)!;
/** The text that comes out, or the error. */
const run = async (input: string, ...ids: string[]) => {
  const r = await last(input, ...ids);
  return "error" in r ? `ERROR ${r.error}` : toText(r.bytes);
};
const bytes = (b: Uint8Array) => Uint8Array.from(b) as Bytes;

describe("each step", () => {
  it.each([
    // RFC 4648, section 10
    ["base64", "Zm9vYmFy", "foobar"],
    ["base64", "Zm9v\r\nYg", "foob"],
    ["base64", "", ""],
    ["base64url", "Pz8_Pj4-", "???>>>"],
    ["url", "a%20b%2Bc+d%C3%B8", "a b+c+dø"],
    ["form", "a+b%2Bc", "a b+c"],
    ["html", "&lt;img src=x onerror=&#97;lert&lpar;1&#x29;&gt; &amp;lt; &nope; &", "<img src=x onerror=alert(1)> &lt; &nope; &"],
    ["html", "&#0;&#xD800;&#99999999;", "\ufffd\ufffd\ufffd"],
    ["html", "&constructor;&toString;", "&constructor;&toString;"],
    ["hex", "48 65:6c\\x6c0x6F", "Hello"],
    ["unicode", "\\u0048\\x69 \\u{1F600} \\uD83D\\uDE00 %u00e6 \\n", "Hi 😀 😀 æ \\n"],
    ["rot13", "Uryyb, Jbeyq 13", "Hello, World 13"],
    ["to-base64", "foobar", "Zm9vYmFy"],
    ["to-base64url", "???>>>ø", "Pz8_Pj4-w7g"],
    ["to-url", "a b&c='ø'(1)*!", "a%20b%26c%3D%27%C3%B8%27%281%29%2A%21"],
    ["to-html", `<a href="x">'&`, "&lt;a href=&quot;x&quot;&gt;&#39;&amp;"],
    ["to-hex", "Hø", "48c3b8"],
    ["to-unicode", "a\\ø😀\n", "a\\u005c\\u00f8\\ud83d\\ude00\\u000a"],
  ])("%s: %j", async (id, input, output) => {
    expect(await run(input, id)).toBe(output);
  });

  it.each([
    ["base64", "Zm9v!", "Character 5, “!”, isn't Base64."],
    ["base64", "Pz8_Pj4-", "Character 4, “_”, isn't Base64. It looks like Base64url."],
    ["base64url", "Pz8/", "Character 4, “/”, isn't Base64url. It looks like Base64."],
    ["base64", "Zm9vY", "This Base64 is cut off: one character is missing or too many."],
    ["base64", "=Zm9", "Character 1, “=”, isn't Base64."],
    ["url", "100% sure", "The % at character 4 has no two hex digits after it."],
    ["url", "%4", "The % at character 1 has no two hex digits after it."],
    ["hex", "48 6", "There is an odd number of hex digits, so one is missing or too many."],
    ["hex", "xyz", "“x” isn't a hex digit."],
    ["gzip", "hello", "This isn't gzip, or it is cut off."],
    ["zlib", "hello", "This isn't deflate with a zlib header, or it is cut off."],
    ["json", "{a:1}", expect.stringMatching(/^This isn't JSON\. The browser says: ./)],
  ])("%s says what is wrong with %j", async (id, input, error) => {
    expect(await last(input, id)).toEqual({ error });
  });

  it("encodes what it decodes, with every character", async () => {
    const all = `${Array.from({ length: 0x250 }, (_, i) => String.fromCharCode(i)).join("")}😀\\u0041%41&amp;`;
    for (const [encode, decode] of [["to-base64", "base64"], ["to-base64url", "base64url"], ["to-url", "url"], ["to-html", "html"], ["to-hex", "hex"], ["to-unicode", "unicode"]] as const) {
      const text = encode === "to-html" || encode === "to-unicode" || encode === "to-url" ? all.replace(/[\0-\x08\x0b\x0e-\x1f\x7f]/g, "") : all;
      const r = await last(text, encode, decode);
      expect("bytes" in r && new TextDecoder().decode(r.bytes), encode).toBe(text);
    }
  });
});

describe("a chain", () => {
  it("gives the result of each step", async () => {
    const packed = toBase64(bytes(gzipSync('{"id":1}')));
    const results = await runSteps(encodeURIComponent(packed), ["url", "base64", "gzip", "json"]);
    expect(results.map((r) => "bytes" in r && toText(r.bytes))).toEqual([packed, null, '{"id":1}', '{\n  "id": 1\n}']);
  });
  it("stops at the step that fails", async () => {
    const results = await runSteps("Zm9v", ["base64", "hex", "rot13"]);
    expect(results).toEqual([{ bytes: fromText("foo") }, { error: "“o” isn't a hex digit." }]);
  });
  it("keeps bytes that aren't text, and says so to a step that needs text", async () => {
    expect(await runSteps("/w+A", ["base64", "to-hex"])).toEqual([{ bytes: bytes(Buffer.from("ff0f80", "hex")) }, { bytes: fromText("ff0f80") }]);
    expect(await last("/w+A", "base64", "rot13")).toEqual({ error: "This step needs text, and what it got isn't text." });
    expect(await last("%ff", "url")).toEqual({ bytes: Uint8Array.of(0xff) });
  });
  it("unpacks all three kinds", async () => {
    for (const [id, pack] of [["gzip", gzipSync], ["zlib", deflateSync], ["deflate", deflateRawSync]] as const) expect(await run(toBase64(bytes(pack("Nordlys ".repeat(1000)))), "base64", id)).toBe("Nordlys ".repeat(1000));
    expect(await run(toBase64(bytes(gzipSync("Nordlys").subarray(0, 15))), "base64", "gzip")).toContain("cut off");
  });
});

describe("what would be too much", () => {
  it("stops something small that unpacks to something huge", async () => {
    const bomb = toBase64(bytes(gzipSync(Buffer.alloc(50_000_000))));
    expect(bomb.length).toBeLessThan(100_000);
    expect(await last(bomb, "base64", "gzip")).toEqual({ error: "More than 4 MB comes out of this step, so it stops here." });
  });
  it("stops a chain that only grows", async () => {
    const results = await runSteps("ø".repeat(1000), Array(14).fill("to-hex"));
    expect(results.at(-1)).toEqual({ error: "More than 4 MB comes out of this step, so it stops here." });
    expect(results.every((r) => "error" in r || r.bytes.length <= MAX_OUTPUT)).toBe(true);
  });
  it("refuses more than a million characters", async () => {
    await expect(runSteps("a".repeat(1_000_001), ["rot13"])).rejects.toThrow("too long for the browser");
  });
  it("stays quick with a million of anything in every step", { timeout: 60_000 }, async () => {
    for (const c of ["a", "%", "&", "&#", "\\u", "\\", "[", '"', '"\\', "0x", " ", "="]) {
      for (const { id } of STEPS) {
        const worked = stopwatch();
        await runSteps(c.repeat(1_000_000 / c.length), [id]);
        expect(worked(), `${id} with ${c}`).toBeLessThan(2500);
      }
    }
  });
});

describe("JSON with line breaks", () => {
  it("changes nothing but the space between", async () => {
    expect(await run('{"big":12345678901234567890,"a":[1,-2.50e3,{}],"a":[],"s":"x, {\\"y\\": [1]}","n":null,"o":{"t":true}}', "json")).toBe(
      '{\n  "big": 12345678901234567890,\n  "a": [\n    1,\n    -2.50e3,\n    {}\n  ],\n  "a": [],\n  "s": "x, {\\"y\\": [1]}",\n  "n": null,\n  "o": {\n    "t": true\n  }\n}',
    );
    expect(await run(' "x" ', "json")).toBe('"x"');
  });
  it("doesn't fill the memory with spaces", async () => {
    expect(await run("[".repeat(100_000) + "]".repeat(100_000), "json")).toMatch(/^ERROR /);
  });
});

describe("guessing the steps", () => {
  it.each([
    ["eyJ1c2VyIjoiYWRhIn0=", ["base64", "json"]],
    [encodeURIComponent(encodeURIComponent("<script>")), ["url", "url"]],
    ["48656c6c6f20776f726c64", ["hex"]],
    [toHex(fromText(toBase64(fromText("Hello, Nordlys")))), ["hex", "base64"]],
    [toBase64(bytes(gzipSync("<b>Hi</b>"))), ["base64", "gzip"]],
    [toBase64(bytes(deflateSync("Hello there"))), ["base64", "zlib"]],
    ["&lt;b&gt;%41", ["url", "html"]],
    ["\\u003cb\\u003e", ["unicode"]],
    ["Pz8_IGhlbGxvIHRoZXJlPj4-", ["base64url"]],
    ['{"next":"https%3A%2F%2Fexample.com"}', ["json"]],
    // Nothing to do
    ["Hello world", []],
    ["password", []],
    ["100% sure", []],
    ["8743b52063cd84097a65d1633f5c74f5", []],
    ["", []],
  ])("%s", async (input, steps) => {
    expect(await guessSteps(input)).toEqual(steps);
  });
  it("comes to an end", async () => {
    let deep = "Hello, Nordlys";
    for (let i = 0; i < 12; i++) deep = toBase64(fromText(deep));
    expect(await guessSteps(deep)).toHaveLength(8);
  });
});
