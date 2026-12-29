import { describe, expect, it } from "vitest";
import { namesBefore, openingTag, pathAt, resolve } from "../src/cursor";
import { Template, type Own, type Reference } from "../src/suggest";

const reference: Reference = {
  components: [
    { name: "severity-summary", label: "Severity summary", description: "How many findings of each severity.", args: [{ key: "show", label: "Count", kind: "select", default: "all", options: [{ value: "all", label: "All findings" }, { value: "open", label: "Open findings" }] }, { key: "bar", label: "Proportion bar", kind: "boolean", default: true }], reads: [{ path: "component.figures", type: "list", description: "One for each severity" }, { path: "component.figures[].share", type: "number", example: "0.25" }, { path: "component.total", type: "number" }] },
    { name: "metric", label: "Metric", description: "One number.", args: [{ key: "label", label: "Label", kind: "text" }] },
  ],
  tags: [{ name: "report-page", description: "One page.", attributes: [{ name: "kind", description: "What it is", values: ["cover"] }] }, { name: "report-body", description: "The report as written.", attributes: [] }],
  directives: ["v-if", "v-else", "v-for"].map((name) => ({ name, description: `About ${name}` })),
  data: ["doc.title", "doc.customer", "tokens.colors.primary", "findings[].severity", "findings[].references[].url", "toc[].href"].map((path) => ({ path, type: "text" })),
  helpers: [{ name: "formatDate", syntax: 'formatDate(d, "long")', description: "A date" }, { name: "PI", syntax: "PI", description: "For drawing" }],
  words: [{ name: "contents", description: "Contents" }],
  pages: ["document", "header"].map((name) => ({ name, description: "" })),
};
const own: Own = {
  components: [{ name: "key-figure", label: "Key figure", description: "One number, large", args: [{ key: "figure", label: "Figure", kind: "number" }] }, { name: "metric", label: "Our metric", description: "", args: [] }],
  templates: ["document", "header", "cover", "contact"],
  settings: [{ key: "accent", label: "Accent", kind: "color" }],
};

/** What is suggested where the | is. */
const at = (marked: string, file = "templates/document.vue") => {
  const offset = marked.indexOf("|");
  const text = marked.replace("|", "");
  const found = new Template(reference, own, file).suggest(text, offset);
  return found && { typed: text.slice(found.from, offset), labels: found.list.map((s) => s.label), list: found.list };
};
const labels = (marked: string, file?: string) => at(marked, file)?.labels;

describe("what can be written", () => {
  it("is a tag after <: the theme's own first, then those of templates and the built-in ones", () => {
    expect(at("<p>x</p>\n<sev|")).toMatchObject({ typed: "sev", labels: ["theme-key-figure", "theme-cover", "theme-contact", "report-page", "report-body", "severity-summary", "metric"] });
    expect(labels("<|")).toHaveLength(7);
    expect(labels("<theme|", "components/key-figure.vue")).not.toContain("theme-key-figure");
    expect(labels("<theme|", "templates/cover.docx.vue")).not.toContain("theme-cover");
    expect(labels("a | b")).toBeUndefined();
    expect(labels("<!-- <sev| -->")).toBeUndefined();
    expect(labels("</re|")).toBeUndefined();
  });
  it("is a property of that component, without those that are there", () => {
    expect(labels("<severity-summary |")).toEqual(["show", ":bar", "v-if", "v-else", "v-for"]);
    expect(labels('<severity-summary show="all" b| v-if="x" />')).toEqual([":bar", "v-else", "v-for"]);
    expect(labels('<severity-summary | :bar="true" />')).toEqual(["show", "v-if", "v-else", "v-for"]);
    expect(at("<theme-key-figure :|")).toMatchObject({ typed: ":", labels: [":figure", "v-if", "v-else", "v-for"] });
    expect(labels("<report-page |>")).toEqual(["kind", "v-if", "v-else", "v-for"]);
  });
  it("is one of the values it allows", () => {
    expect(labels('<severity-summary show="|"')).toEqual(["all", "open"]);
    expect(labels('<report-page kind="|">')).toEqual(["cover"]);
    expect(labels('<p class="|">')).toEqual([]);
  });
  it("is what a template can read, one step at a time", () => {
    expect(labels("{{ | }}")).toEqual(["s", "doc", "tokens", "findings", "toc", "formatDate", "PI"]);
    expect(at("{{ doc.ti| }}")).toMatchObject({ typed: "ti", labels: ["title", "customer"] });
    expect(labels('<p v-if="tokens.|"></p>')).toEqual(["colors"]);
    expect(labels('<i :style="{ color: tokens.colors.| }">')).toEqual(["primary"]);
    expect(labels("{{ s.| }}")).toEqual(["accent"]);
    expect(labels("{{ findings[0].| }}")).toEqual(["severity", "references"]);
    expect(labels("{{ findings[0]?.references[1]?.| }}")).toEqual(["url"]);
  });
  it("follows the names that a template makes", () => {
    expect(labels('<li v-for="f in findings"><b>{{ f.| }}</b></li>')).toEqual(["severity", "references"]);
    expect(labels('<li v-for="(f, i) in findings.slice(0, 3)"><a v-for="r in f.references" :href="r.|"></a></li>')).toEqual(["url"]);
    expect(labels("{{ findings.filter(x => x.| }}")).toEqual(["severity", "references"]);
    expect(labels("{{ count(findings, (x) => x.| }}")).toEqual(["severity", "references"]);
    expect(labels('<li v-for="f in findings">{{ | }}</li>')?.[0]).toBe("f");
    expect(labels('<li v-for="f in groupBy(findings, 1)">{{ f.| }}</li>')).toEqual([]);
  });
  it("is a word in t(), and nothing in another text", () => {
    expect(at('{{ t("con|") }}')).toMatchObject({ typed: "con", labels: ["contents"] });
    expect(labels('<p :title="t(\'|\')">')).toEqual(["contents"]);
    expect(labels('{{ doc.title + "a | b" }}')).toBeUndefined();
  });
  it("is what the built-in component works out, in the theme's own version of it", () => {
    expect(labels("{{ component.| }}", "components/severity-summary.vue")).toEqual(["figures", "total"]);
    expect(labels('<i v-for="f in component.figures">{{ f.| }}', "components/severity-summary.vue")).toEqual(["share"]);
    expect(labels("{{ component.| }}")).toEqual([]);
  });
  it("is its own properties, in a component of the theme", () => {
    expect(labels("{{ props.| }}", "components/key-figure.vue")).toEqual(["figure"]);
    expect(labels("{{ | }}", "components/key-figure.docx.vue")).toContain("figure");
  });
  it("puts the cursor where the value goes", () => {
    const insert = (marked: string, label: string) => at(marked)!.list.find((s) => s.label === label)!.insert;
    expect(insert("<severity-summary |", "show")).toBe('show="$1"');
    expect(insert("<severity-summary |", "v-else")).toBe("v-else");
    expect(insert("{{ | }}", "formatDate")).toBe("formatDate($1)");
    expect(insert("{{ | }}", "PI")).toBe("PI");
  });
  it("doesn't stumble over what is half written", () => {
    for (const text of ['<p class="a', "<p class=", "{{", "{{ a", "<", "</", "<p <b", "<a href='x\" |", "}}", '<p :x="{ a: 1 }"', "< >"]) for (let i = 0; i <= text.length; i++) expect(() => new Template(reference, own, "templates/cover.vue").suggest(text, i)).not.toThrow();
  });
});

describe("what something is", () => {
  const about = (marked: string, file = "templates/cover.vue") => new Template(reference, own, file).about(marked.replace("|", ""), marked.indexOf("|"));
  it("is said about tags, properties, values and fields", () => {
    expect(about("<severity-|summary />")).toMatchObject({ from: 1, to: 17, title: "severity-summary: Severity summary", about: "How many findings of each severity." });
    expect(about('<severity-summary sh|ow="all" />')).toMatchObject({ title: "show: all | open", about: 'Count\n\nDefault: `"all"`' });
    expect(about('<severity-summary show="op|en" />')).toMatchObject({ title: "open: Open findings" });
    expect(about('<severity-summary :b|ar="true" />')).toMatchObject({ title: ":bar: boolean" });
    expect(about("{{ doc.cust|omer }}")).toMatchObject({ from: 7, to: 15, title: "customer: text" });
    expect(about('<i v-for="f in component.figures">{{ f.sha|re }}', "components/severity-summary.vue")).toMatchObject({ title: "share: number", about: "For example `0.25`" });
    expect(about("{{ format|Date(today) }}")).toMatchObject({ title: 'formatDate: formatDate(d, "long")' });
  });
  it("isn't said about anything else", () => {
    for (const text of ["pl|ain", "<p>a |  b</p>", "{{ doc.not|hing }}", "<di|v>", '<p class="a|b">']) expect(about(text), text).toBeUndefined();
  });
});

it("finds where an opening tag ends, for the line that the inspector marks", () => {
  const tag = (text: string) => text.slice(0, openingTag(text, 0));
  expect(tag('<div class="a">text</div>')).toBe('<div class="a">');
  expect(tag('<p v-if="a > b" :title="`>`"\n  class="c"\n>text</p>')).toBe('<p v-if="a > b" :title="`>`"\n  class="c"\n>');
  expect(tag("<report-contents />\n<p>")).toBe("<report-contents />");
  // Still being typed: only where it begins.
  expect(tag('<div class="a')).toBe("<");
});

it("reads the path before the cursor", () => {
  expect(pathAt("a + findings[0]?.ref")).toEqual({ path: "findings[]", word: "ref" });
  expect(pathAt("upper(x).le")).toBeUndefined();
  const names = namesBefore('<i v-for="a in list"><b v-for="c in a.more">', 100);
  expect(resolve("c.name", names)).toBe("list[].more[].name");
});
