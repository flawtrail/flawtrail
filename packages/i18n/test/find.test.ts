import { describe, expect, it } from "vitest";
import { textCalls } from "../src/calls.ts";
import { findTexts, looksLikeText } from "../src/find.ts";
import { apply, nameFor, plan, readPlans } from "../src/move.ts";

const vue = (template: string, script = "") => `<script setup lang="ts">\n${script}\n</script>\n\n<template>\n${template}\n</template>\n`;
const found = (source: string, path = "apps/web/app/pages/a.vue") => findTexts(source, path).map((f) => f.text);

describe("finding the texts in the code", () => {
  it("knows words from classes, addresses and names", () => {
    for (const s of ["Sign in", "Delete this finding?", "Loading…", "wrong code or password", "Read-only"]) expect(looksLikeText(s), s).toBe(true);
    for (const s of ["flex items-center gap-2", "text-sm text-muted", "https://a.example/x y", "M12 2 L4 5", "settings.manage", "Enter", "id-x", "#a .b"]) expect(looksLikeText(s), s).toBe(false);
  });
  it("finds them in the page, in attributes and in the script", () => {
    expect(found(vue('<h1 class="flex">Your account</h1><Field label="Your name" name="name" /><Button :title="open ? \'Close it\' : \'Open it\'" />', 'const error = ref("");\nerror.value = "Choose a longer password.";'))).toEqual([
      "Choose a longer password.",
      "Your account",
      "Your name",
      "Close it",
      "Open it",
    ]);
  });
  it("keeps a sentence together", () => {
    expect(found(vue('<p>Read <NuxtLink to="/docs">the guide</NuxtLink>, {{ me.name }}.</p>'))).toEqual(["Read <link>the guide</link>, {{name}}."]);
    expect(found(vue("<p>{{ plural(n, 'finding') }} to review</p>"))).toEqual(["{{count}} finding to review | {{count}} findings to review"]);
  });
  it("leaves what is in the language files, and what the code says stays", () => {
    expect(found(vue("<h1>{{ $t('home.title') }}</h1><p translate=\"no\">In English for all</p>", 'const x = "For the log only"; // stays English: only in the log'))).toEqual([]);
  });
  it("finds only what the server refuses with", () => {
    const code = 'const log = "Something for the log here";\nif (!x) throw createError({ statusCode: 404, statusMessage: "Finding not found" });';
    expect(findTexts(code, "apps/web/server/api/a.get.ts")).toMatchObject([{ text: "Finding not found", kind: "error", error: { status: "404" } }]);
  });
});

describe("moving them", () => {
  const file = "apps/web/app/pages/a.vue";
  const source = vue('<h1>Your place</h1>\n<p>Read <NuxtLink to="/docs">the guide</NuxtLink>, {{ me.name }}.</p>\n<Field label="Your place" />', 'const title = "What is new here";');
  it("starts with a plan", () => {
    expect(nameFor("Read the guide first")).toBe("readGuideFirst");
    const p = plan(file, source, "home.a");
    expect(p).toContain(`${file} home.a 4`);
    // The same text gets the same name.
    expect(p.match(/^\d+ place$/gm)).toHaveLength(2);
  });
  it("writes the code and the texts", () => {
    const [p] = readPlans(`${file} home.a 4\n1 news\n  nb Hva som er nytt her\n2 place\n  nb Stedet ditt\n3 guide\n  en Read <link>the guide</link>, {{person}}.\n  person = me.name\n4 place\n`);
    const done = apply(p!, source);
    expect(done.source).toContain('const title = $t("home.a.news");');
    expect(done.source).toContain('<h1>{{ $t("home.a.place") }}</h1>');
    expect(done.source).toContain(`:label="$t('home.a.place')"`);
    expect(done.source).toContain('<TextParts text="home.a.guide" :values="{ person: me.name }"><template #link="{ text }"><NuxtLink to="/docs">{{ text }}</NuxtLink></template></TextParts>');
    expect(done.texts.nb).toEqual({ "home.a.news": "Hva som er nytt her", "home.a.place": "Stedet ditt" });
    expect(findTexts(done.source, file)).toEqual([]);
  });
  it("doesn't use a plan for a file that has changed", () => {
    expect(() => apply(readPlans(`${file} home.a 3\n1 news\n`)[0]!, source)).toThrow("Make it again");
  });
  it("makes the server refuse by name", () => {
    const code = 'throw createError({ statusCode: 404, statusMessage: "Finding not found" });';
    const done = apply(readPlans("apps/web/server/api/a.get.ts errors.finding 1\n1 missing\n")[0]!, code);
    expect(done.source).toBe('throw sayError(404, "finding.missing");');
  });
  it("gives a package its $t", () => {
    const done = apply(readPlans("packages/ui/src/A.vue ui 1\n1 close\n")[0]!, vue("<p>Close this now</p>"));
    expect(done.source).toContain('import { $t } from "@flawtrail/i18n/say";');
  });
});

describe("reading what the code asks for", () => {
  const calls = (source: string, path = "a.vue") => textCalls(source, path).map(({ keys, values }) => ({ keys, values }));
  it("sees the names and the values", () => {
    expect(calls(vue(`<p :title="$t(open ? 'ui.a' : 'ui.b')">{{ $t("ui.c", { count, name: x }) }}</p><TextParts text="ui.d" :values="{ n }"><template #link>x</template></TextParts>`, "const s = $t(`ui.e.${k}`, given);"))).toEqual([
      { keys: ["ui.e."], values: null },
      { keys: ["ui.a", "ui.b"], values: [] },
      { keys: ["ui.c"], values: ["count", "name"] },
      { keys: ["ui.d"], values: ["n", "link"] },
    ]);
    expect(calls('throw sayError(404, "finding.missing", { id });', "a.ts")).toEqual([{ keys: ["errors.finding.missing"], values: ["id"] }]);
  });
  it("sees a text that is read too early", () => {
    expect(textCalls('export const A = [$t("ui.a")];\nexport const b = () => $t("ui.b");', "a.ts").map((c) => c.tooEarly)).toEqual([true, false]);
  });
});
