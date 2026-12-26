import { describe, expect, it } from "vitest";
import { companyNames, demoAsset, DEMO, DEMO_ASSETS, findMentions, mergeTheme, moveThemeAssets, openTodo, parseThemeTokens, prepareForSharing, settleTheme, themeAssetIds, themeCodeFiles, themeCodeSchema, themeValueLabel, type ThemeTokens } from "../src";

const code = themeCodeSchema.parse({
  templates: { footer: "<div>{{ s.contactEmail }}</div>\n<p>Made by Nordlys Energi, post@nordlys.example</p>", header: "<div />" },
  styles: ".a { color: red }",
  settings: {
    groups: [
      { title: "Contact", fields: [
        { key: "contactEmail", label: "Email address", type: "text", default: "" },
        { key: "contactTitle", label: "Heading", type: "text", default: "Questions?" },
        { key: "bars", label: "Bars", type: "boolean", default: true },
        { key: "photo", label: "Photo", type: "image" },
        { key: "display", label: "Display font", type: "font", default: "Inter" },
      ] },
    ],
  },
});
const own = (): ThemeTokens =>
  parseThemeTokens({
    identity: { companyName: "Nordlys Energi", logo: { assetId: "real-logo" }, logoInverse: { assetId: "real-inverse" } },
    colors: { primary: "#0a4a5a" },
    cover: { fields: ["projectCode"], image: { assetId: "office" }, footerText: "Nordlys Energi AS, Storgata 1" },
    header: { left: "NORDLYS ENERGI: internal", right: "{title}" },
    footer: { left: "Call +47 22 33 44 55" },
    labels: [{ key: "a", name: "Nordlys secret" }, { key: "b", name: "Open" }],
    fonts: { heading: "Nordlys Sans", body: "Free Serif", custom: [{ family: "Nordlys Sans", assetId: "brand-font" }, { family: "Free Serif", assetId: "f2" }] },
    code,
    settings: { contactEmail: "kari@nordlys.example", contactTitle: "Ask Kari", bars: false, photo: "team-photo", display: "Nordlys Sans" },
  });
const share = (over = {}) => prepareForSharing(own(), { names: ["Nordlys Energi"], fonts: { "Free Serif": "OFL-1.1" }, pictures: [], ...over });

describe("sharing a theme", () => {
  it("leaves nothing of the company in its values", () => {
    const { tokens } = share();
    const { code: _code, ...values } = tokens;
    expect(JSON.stringify(values)).not.toMatch(/nordlys|storgata|kari|22 33|real-|office|team-photo|brand-font|projectcode/i);
    expect(tokens.identity.companyName).toBe(DEMO.company);
    expect(tokens.header.left).toBe("{company}: internal");
    expect(tokens.footer.left).toBe(`Call ${DEMO.phone}`);
    expect(tokens.labels.map((l) => l.name)).toEqual(["Fjellvakt secret", "Open"]);
    expect(tokens.settings).toEqual({ contactEmail: DEMO.email, bars: false, photo: DEMO_ASSETS.picture });
  });

  it("keeps the design, and what the author may pass on", () => {
    const { tokens } = share({ pictures: ["cover.image", "settings.photo"] });
    expect(tokens.colors.primary).toBe("#0a4a5a");
    expect(tokens.cover.image).toEqual({ assetId: "office" });
    expect(tokens.settings.photo).toBe("team-photo");
    expect(tokens.fonts).toMatchObject({ body: "Free Serif", heading: "Schibsted Grotesk" });
    expect(tokens.fonts.custom.map((f) => f.family)).toEqual(["Free Serif"]);
    expect(tokens.code).toEqual(code);
  });

  it("says what is made up and what was replaced", () => {
    const { demo, changes } = share();
    expect(demo.sort()).toEqual(["cover.footerText", "cover.image", "footer.left", "identity.companyName", "identity.logo", "identity.logoInverse", "settings.contactEmail", "settings.photo"]);
    expect(changes.map((c) => c.label)).toEqual(expect.arrayContaining(["Company name", "Email address", "Heading", "The font Nordlys Sans", "Header left"]));
    const plain = prepareForSharing(parseThemeTokens({}), { names: [], fonts: {}, pictures: [] });
    expect(plain.demo).toEqual(["identity.companyName"]);
  });

  it("points out what its code says", () => {
    expect(findMentions(themeCodeFiles(code), ["Nordlys Energi"])).toEqual([
      { file: "footer.vue", line: 2, text: "Nordlys Energi" },
      { file: "footer.vue", line: 2, text: "post@nordlys.example" },
    ]);
    expect(findMentions({ "a.vue": 'xmlns="http://www.w3.org/2000/svg" security@example.com https://example.com/x 2026-11-20 +2px nordlyset' }, ["Nordlys Energi"])).toEqual([]);
  });

  it("doesn't take a common word for a name", () => {
    expect(companyNames(["Security Team", "Company", "Bjørk & Co"])).toEqual(["Security Team", "Bjørk & Co", "Bjørk"]);
  });

  it("draws the pictures it refers to", () => {
    const { tokens } = share();
    for (const id of themeAssetIds(tokens).filter((i) => i.startsWith("demo-"))) expect(demoAsset(id, tokens)).toMatch(/^<svg .*<\/svg>$/);
    expect(demoAsset("something", tokens)).toBeNull();
  });
});

describe("installing a shared theme", () => {
  const us = { companyName: "Us", logo: { assetId: "ours" }, logoInverse: null };
  it("puts the organisation in, and no words about anyone else", () => {
    const { tokens, demo } = share();
    const r = settleTheme(tokens, demo, us);
    const { code: _code, ...values } = r.tokens;
    expect(JSON.stringify(values)).not.toMatch(/fjellvakt security|example\.com|demo-logo|00 00/i);
    expect(r.tokens.cover.image).toEqual({ assetId: DEMO_ASSETS.picture });
    expect(r.tokens.identity).toMatchObject(us);
    expect(r.todo.sort()).toEqual(["cover.footerText", "cover.image", "footer.left", "settings.contactEmail", "settings.photo"]);
    expect(openTodo(r.tokens, r.todo, r.tokens)).toEqual(r.todo);
    const filled = { ...r.tokens, cover: { ...r.tokens.cover, image: null, footerText: "Us" }, settings: { contactEmail: "a@b.example", photo: "ours" } };
    expect(openTodo(filled, r.todo, r.tokens)).toEqual(["footer.left"]);
    expect(settleTheme(tokens, demo, { ...us, logo: null }).todo).toContain("identity.logo");
  });

  it("takes the company's name out even when the file doesn't say it's made up, and nothing else", () => {
    const { tokens } = settleTheme(parseThemeTokens({ identity: { companyName: "Evil Corp" } }), ["colors.primary", "code", "__proto__", "settings.nope"], us);
    expect(tokens).toEqual(parseThemeTokens({ identity: us }));
  });

  it("moves pictures, and leaves out those that didn't come along", () => {
    const t = moveThemeAssets(own(), new Map([["office", "new-1"], ["f2", "new-2"]]));
    expect(themeAssetIds(t).sort()).toEqual(["new-1", "new-2"]);
  });
});

describe("updating a theme", () => {
  const base = parseThemeTokens({ colors: { primary: "#111111", accent: "#222222" }, code });
  const next = parseThemeTokens({ colors: { primary: "#333333", accent: "#444444" }, code: { ...code, templates: { ...code.templates, header: "<div>new</div>", footer: "<div>new</div>", background: "<div />" } } });

  it("takes everything when nothing was changed here", () => {
    expect(mergeTheme(base, next, base)).toEqual({ tokens: next, kept: [] });
  });

  it("keeps every change made here, and names the ones it would have changed", () => {
    const mine = structuredClone(base);
    mine.colors.accent = "#abcdef";
    mine.colors.link = "#123456";
    mine.settings.contactEmail = "us@example.com";
    mine.code!.templates.footer = "<div>ours</div>";
    const { tokens, kept } = mergeTheme(base, next, mine);
    expect(tokens.colors).toMatchObject({ primary: "#333333", accent: "#abcdef", link: "#123456" });
    expect(tokens.settings.contactEmail).toBe("us@example.com");
    expect(tokens.code!.templates).toEqual({ footer: "<div>ours</div>", header: "<div>new</div>", background: "<div />" });
    expect(kept.map((k) => themeValueLabel(k, code)).sort()).toEqual(["Accent", "footer.vue"]);
  });

  it("doesn't bring back what was taken out here, unless nobody touched it", () => {
    const mine = structuredClone(base);
    delete mine.code!.templates.header;
    expect(mergeTheme(base, base, mine).tokens.code!.templates).not.toHaveProperty("header");
    const { tokens, kept } = mergeTheme(base, next, mine);
    expect(tokens.code!.templates).not.toHaveProperty("header");
    expect(kept).toContain("code.templates.header");
    expect(mergeTheme(base, next, { ...base, code: null })).toMatchObject({ tokens: { code: null }, kept: ["code"] });
  });
});
