import { describe, expect, it } from "vitest";
import { csvTable } from "../src/csv.ts";
import { htmlLinks, htmlText } from "../src/html.ts";
import { cweOf, page, vectorOf } from "../src/issues.ts";
import { jsonObjects } from "../src/json.ts";

describe("CSV", () => {
  it("finds a table below other lines, with any separator", () => {
    for (const s of [",", ";", "\t"]) {
      const table = csvTable(`"Report"${s}"x"\n\n"IP"${s}"QID"${s}"Title"\n"192.0.2.1"${s}"7"${s}"One"\n`, "QID", "Title")!;
      expect(table.columns).toEqual(["IP", "QID", "TITLE"]);
      expect([...table.rows].map((cell) => [cell("QID"), cell("NAME", "TITLE"), cell("CONSTRUCTOR")])).toEqual([["7", "One", ""]]);
    }
    expect(csvTable("a,b\n1,2", "QID", "Title")).toBeNull();
  });
});

describe("JSON", () => {
  const read = (text: string) => {
    let cut = false;
    return { objects: [...jsonObjects(text, () => (cut = true))], cut };
  };
  it("gives the objects of a list one by one", () => {
    const list = [{ a: `}"{\\` }, { b: { c: [{ d: 1 }] } }, {}];
    expect(read(JSON.stringify(list))).toEqual({ objects: list, cut: false });
    expect(read(JSON.stringify(list, null, 2))).toEqual({ objects: list, cut: false });
  });
  it("says when the end is missing", () => {
    expect(read(`[{"a":1},{"b":`)).toEqual({ objects: [{ a: 1 }], cut: true });
    expect(read(`[{"a":1},{"b":"x`)).toEqual({ objects: [{ a: 1 }], cut: true });
    expect(() => read("[{a:1}]")).toThrow(/valid JSON/);
  });
});

describe("HTML", () => {
  it("keeps paragraphs, lists and code", () => {
    expect(htmlText(`<p>One\n two</p><p>Three&nbsp;&amp; four</p><ul><li>a</li><li><p>b</p></li></ul>`)).toBe("One two\n\nThree & four\n- a\n- b");
    expect(htmlText(`Run:<pre>a\n  b</pre>then<br/>stop`)).toBe("Run:\na\n  b\nthen\nstop");
    expect(htmlText("a line\nanother line")).toBe("a line\nanother line");
  });
  it("keeps tags that the text is about", () => {
    expect(htmlText(`Close the <script> and <form action="x"> &lt;b&gt;`)).toBe(`Close the <script> and <form action="x"> <b>`);
    expect(htmlText("&#x41;&#66; &unknown; &#0; &#xffffff;")).toBe("AB &unknown; &#0; &#xffffff;");
  });
  it("finds links", () => {
    expect(htmlLinks(`<a href="https://a.example/?x=1&amp;y=2">a</a> (see http://b.example/c). <a href="javascript:alert(1)">`)).toEqual(["https://a.example/?x=1&y=2", "http://b.example/c"]);
  });
});

describe("scores and places", () => {
  it("reads CVSS vectors with and without a version", () => {
    expect(vectorOf("7.5 (AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N)")).toBe("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N");
    expect(vectorOf("CVSS:3.0/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N/E:U/RL:O")).toBe("CVSS:3.0/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N");
    expect(vectorOf("AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:N/VA:N/SC:N/SI:N/SA:N")).toBe("CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:N/VA:N/SC:N/SI:N/SA:N");
    for (const none of ["AV:N/AC:L/Au:N/C:P/I:P/A:P", "7.5", ""]) expect(vectorOf(none)).toBeUndefined();
  });
  it("reads the first CWE", () => {
    expect(["CWE-79", "79", "79,80", "cwe: 089", "", "A03"].map(cweOf)).toEqual([79, 79, 79, 89, undefined, undefined]);
  });
  it("leaves out queries and logins of pages", () => {
    expect(page("https://ada:x@a.example/b?c=d#e")).toBe("https://a.example/b");
    expect(page("https://a.example/@ada?x=@")).toBe("https://a.example/@ada");
  });
});
