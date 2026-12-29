import { loadTexts } from "@flawtrail/i18n/files";
import { expect, it } from "vitest";
import { THEME_TOPICS, componentReference, themeReference, themeReferenceParts, type ThemeTopic } from "../src/theme/describe";

loadTexts();

it("says everything a theme can use, topic by topic, in as much text as an agent has room for", () => {
  const all = themeReference();
  for (const topic of Object.keys(THEME_TOPICS) as ThemeTopic[]) {
    expect(all).toContain(themeReference(topic));
    expect(themeReferenceParts(topic)[topic]!.length).toBeGreaterThan(0);
    expect(themeReference(topic).length).toBeLessThan(10_000);
  }
  for (const said of ['colors.primary: Primary. #rrggbb. default "#1f5a6e"', "typography.baseSize: Text size. number 7–16 pt. default 10.5", "<report-page", "formatDate(", "severity-summary", "{{#if ", "--d-primary", "contents: Contents", "output.format", "JetBrains Mono"]) expect(all).toContain(said);
  expect(all).not.toMatch(/undefined|\[object/);
});

it("says what the theme's own version of a built-in component can read", () => {
  const text = componentReference("severity-summary")!;
  for (const said of ["show: Count", "component.figures[]", "components/severity-summary.vue"]) expect(text).toContain(said);
  expect(text).not.toMatch(/undefined|\[object/);
  expect(componentReference("no-such")).toBeUndefined();
});
