import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

// Going from one page in Settings to the next, only what is on the page should change.
// So all of them are an AppPage, which has one column for everybody, and none has a
// width of its own.

const PAGES = fileURLToPath(new URL("../app/pages/", import.meta.url));
const read = (file: string) => readFileSync(PAGES + file, "utf8").replaceAll("\r\n", "\n");
/** What is seen beside the menu. The customers are there too (nuxt.config.ts). */
const files = ["settings", "customers"].flatMap((dir) =>
  readdirSync(PAGES + dir, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".vue")).map((f) => `${dir}/${f.replaceAll("\\", "/")}`),
);
const beside = files.filter((f) => !/fullBleed: true/.test(read(f)));
/** What a page is: everything directly in its template. */
const outermost = (file: string) => [.../^<template>\n(.*)^<\/template>/ms.exec(read(file))![1]!.matchAll(/^ {2}<([A-Z]\w*)/gm)].map((m) => m[1]!);

it("only the theme designer takes the whole window", () => {
  expect(files.length).toBeGreaterThan(20);
  expect(files.filter((f) => !beside.includes(f))).toEqual(["settings/themes/[id].vue"]);
});

it.each(beside)("%s is an AppPage", (file) => {
  // A plugin's own screen is a frame in the same column.
  const allowed = file === "settings/plugins/[id]/[view].vue" ? ["AppPage", "PluginPage"] : ["AppPage"];
  const is = outermost(file);
  expect(is.length).toBeGreaterThan(0);
  expect(is.filter((name) => !allowed.includes(name)), "A page in Settings begins with <AppPage>, so that its title is where the others have theirs").toEqual([]);
});

it.each(beside)("%s doesn't choose how wide it is", (file) => {
  const own = read(file).match(/<PageBody\b|\bPAGE_(?:WIDTH|COLUMN)\b|<AppPage[^>]*\s:?(?:kind|width|class|style)=/g) ?? [];
  expect(own, "Every page has the whole column. What is on a form goes in a SettingsSection, which keeps it readable").toEqual([]);
});
