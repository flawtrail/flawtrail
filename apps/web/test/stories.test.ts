import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

// Storybook is where people look before they build something, so what isn't in it
// gets built twice. Every shared component has a story with its name, or a reason
// not to.

/** Where shared components are, and the folder in apps/storybook/stories with their stories. */
const SHARED = {
  "packages/ui/src/components": "ui",
  "packages/renderer/src/components": "document",
  "apps/web/app/components/app": "app",
  "apps/web/app/components/home": "app",
  "apps/web/app/components/insights": "app",
  "apps/web/app/components/sec": "app",
};

const WITHOUT_STORY: Record<string, string> = {
  HomeAsset: "One line of the inventory's widgets, and seen there.",
  MenuItems: "The inside of Menu, and seen there.",
  ColorPickerPanel: "The inside of ColorPicker, and seen there.",
  AboutDialog: "One for the whole app.",
  AddressText: "A part of ScopeTable and Finding, and seen there. In the app it is TechText.",
  AppPalette: "One for the whole app. The look is CommandPalette.",
  AppPictureEditor: "One for the whole app. The look is PictureEditor.",
  AppSidebar: "One for the whole app, and it needs someone signed in. Its links are SidebarLink.",
  DesignAssistant: "Works with the AI on the server.",
  SessionEnd: "One for the whole app, and the server says when it shows.",
  ShortcutsDialog: "One for the whole app.",
  VersionSheet: "Gets the versions from the server. What it compares with is DocCompare.",
  TimeAwayDialog: "One for the whole app. The inside is AwayList, in Your account too.",
};

const path = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));
const plain = (name: string) => name.replace(/[^a-z\d]/gi, "").toLowerCase();

/** The names in the sidebar: "Command palette" of "UI/Command palette", and every story. */
function storyNames(folder: string): Set<string> {
  const files = readdirSync(path(folder)).filter((f) => f.endsWith(".stories.ts"));
  const code = files.map((f) => readFileSync(path(`${folder}/${f}`), "utf8")).join("\n");
  return new Set([...code.matchAll(/\btitle: "(?:[^"]*\/)?([^"/]+)"|^export const (\w+)/gm)].map((m) => plain(m[1] ?? m[2]!)));
}

const without = Object.entries(SHARED).flatMap(([folder, name]) => {
  const stories = `apps/storybook/stories/${name}`;
  const names = storyNames(stories);
  const components = readdirSync(path(folder)).flatMap((f) => (f.endsWith(".vue") ? [f.slice(0, -4)] : []));
  return components.filter((c) => !names.has(plain(c))).map((component) => ({ component, folder, stories }));
});

it("every shared component has a story", () => {
  const missing = without.filter((w) => !(w.component in WITHOUT_STORY)).map((w) => `${w.component} (${w.folder}) has no story. Add one with that name to ${w.stories}, so people find it before they build another. If it can't have one, say why in WITHOUT_STORY in apps/web/test/stories.test.ts.`);
  expect(missing, missing.join("\n")).toEqual([]);
});

it("the exceptions are still needed", () => {
  const stale = Object.keys(WITHOUT_STORY).filter((c) => !without.some((w) => w.component === c)).map((c) => `${c} has a story now, or is gone. Take it out of WITHOUT_STORY in apps/web/test/stories.test.ts.`);
  expect(stale, stale.join("\n")).toEqual([]);
});
