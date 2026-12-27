import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import {
  ACTIVITY, ACTIVITY_GROUPS, AWAY_KINDS, CRITICALITY_META, EMAIL_KINDS, ENGAGEMENT_STATUS_META, ENGAGEMENT_TYPE_META, EVIDENCE_META, FINDING_STATE_META, MEMBER_ROLE_META,
  OWNER_ROLE_META, REMEDIATION_META, SCOPE_KIND_META, SEVERITY_META, STATE_TRANSITIONS, SYSTEM_KIND_META,
} from "@flawtrail/core";
import { textCalls, type Call } from "@flawtrail/i18n/calls";
import { flatten, type Text } from "@flawtrail/i18n/check";
import { LOCALES, readAll } from "@flawtrail/i18n/files";
import { findTexts } from "@flawtrail/i18n/find";
import { textsLeft, textsUsed } from "@flawtrail/i18n/vite";
import { describe, expect, it } from "vitest";

// What TypeScript can't see about the texts: that no new ones are written into the code,
// that each gets the values it has places for, and that none is left behind.

const root = join(LOCALES, "..");
const filesIn = (dir: string) =>
  readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.(?:vue|ts)$/.test(e.name))
    .map((e) => relative(root, join(e.parentPath, e.name)).replaceAll("\\", "/"))
    .filter((f) => !/\/(?:node_modules|test|e2e|\.nuxt|\.output)\//.test(f));
const read = (file: string) => readFileSync(join(root, file), "utf8");

const english = new Map(Object.entries(readAll().en!).flatMap(([area, texts]) => [...flatten(texts)].map(([key, text]) => [`${area}.${key}`, text] as const)));

describe("texts in the code", () => {
  const left = textsLeft("apps/web/texts-left.txt");
  // The parts of the app that people read. What is in English for good, such as the
  // command line, isn't here.
  const files = ["apps/web/app", "apps/web/server", "packages/ui/src", "packages/editor/src"].flatMap(filesIn);
  const withTexts = new Set(files.filter((f) => findTexts(read(f), f).length));

  it("don't come in anymore: they go to locales/en", () => {
    const listed = new Set(left);
    const where = [...withTexts].filter((f) => !listed.has(f)).flatMap((f) => findTexts(read(f), f).map((t) => `${f}:${t.line} ${t.text}`));
    expect(where, "Use $t, or sayError on the server. A text that is English for everybody says so: a comment with \"stays English\" and why, or translate=\"no\".").toEqual([]);
  });
  it("aren't in a file that is off the list", () => {
    expect(left.filter((f) => !existsSync(join(root, f)) || !withTexts.has(f)), "These are done. Run: pnpm i18n:left").toEqual([]);
    expect(new Set(left).size).toBe(left.length);
  });
});

describe("texts that the code asks for", () => {
  const files = ["apps/web/app", "apps/web/server", "apps/worker/src", "packages/core/src", "packages/renderer/src", "packages/db/src", "packages/ui/src", "packages/editor/src"].flatMap(filesIn);
  const calls: (Call & { file: string })[] = files.flatMap((file) => (/\$t\(|text(?:In)?\(|Text\(|sayError\(|said\(|<TextParts/.test(read(file)) ? textCalls(read(file), file).map((c) => ({ ...c, file })) : []));
  const places = (text: Text) => new Set((typeof text === "string" ? [text] : Object.values(text)).flatMap((s) => [...s.matchAll(/\{\{(\w+)\}\}|<(\w+)>/g)].map((m) => (m[1] ?? m[2])!)));

  it("get every value they have a place for, and a number for their plural", () => {
    const wrong = calls.flatMap(({ file, line, keys, values }) =>
      keys.flatMap((key) => {
        const text = english.get(key);
        if (text === undefined || !values) return [];
        const missing = [...places(text), ...(typeof text === "string" ? [] : ["count"])].filter((name) => !values.includes(name));
        return missing.length ? [`${file}:${line} ${key} needs ${[...new Set(missing)].join(", ")}`] : [];
      }),
    );
    expect(wrong).toEqual([]);
  });
  it("are asked for when somebody looks, not when the file is read", () => {
    // Read once, a text is in English, or in the language of whoever came first.
    expect(calls.filter((c) => c.tooEarly).map((c) => `${c.file}:${c.line} ${c.keys[0]}`)).toEqual([]);
  });
  it("are all the texts there are", () => {
    const used = new Set(files.flatMap((f) => textsUsed(read(f))));
    for (const c of calls) for (const k of c.keys) used.add(k);
    const groups = [...used].filter((k) => k.endsWith("."));
    // The words with a fixed meaning are all there for the pages that will use them.
    const ready = /^(?:terms|activity)\./;
    expect([...english.keys()].filter((k) => !used.has(k) && !ready.test(k) && !groups.some((g) => k.startsWith(g)))).toEqual([]);
  });
});

describe("words that are in packages/core as well", () => {
  // The exported audit log, webhooks, the API and the AI use those of core, in English.
  it.each<[string, Record<string, { label: string; description?: string }>]>([
    ["severity", SEVERITY_META],
    ["criticality", CRITICALITY_META],
    ["systemKind", SYSTEM_KIND_META],
    ["ownerRole", OWNER_ROLE_META],
    ["engagementType", ENGAGEMENT_TYPE_META],
    ["engagementStatus", ENGAGEMENT_STATUS_META],
    ["memberRole", MEMBER_ROLE_META],
    ["scopeKind", SCOPE_KIND_META],
    ["findingState", FINDING_STATE_META],
    ["remediation", REMEDIATION_META],
    ["evidence", EVIDENCE_META],
    ["away", AWAY_KINDS],
  ])("say the same in both places: %s", (group, words) => {
    const about = english.has(`terms.${group}.${Object.keys(words)[0]}.label`);
    const here = Object.fromEntries(Object.entries(words).flatMap(([k, w]) => (about ? [[`${k}.label`, w.label], [`${k}.about`, w.description]] : [[k, w.label]])));
    const start = `terms.${group}.`;
    expect(Object.fromEntries([...english].filter(([k]) => k.startsWith(start)).map(([k, v]) => [k.slice(start.length), v]))).toEqual(here);
  });
  it("say the same for the steps of a finding, the activity and the emails", () => {
    for (const [from, steps] of Object.entries(STATE_TRANSITIONS)) for (const { to, label } of steps) expect(english.get(`terms.findingStep.${from}.${to}`)).toBe(label);
    for (const [action, { label }] of Object.entries(ACTIVITY)) expect((english.get(`activity.did.${action}`) as string).replace(" {{what}}", "")).toBe(label);
    for (const [group, label] of Object.entries(ACTIVITY_GROUPS)) expect(english.get(`activity.groups.${group}`)).toBe(label);
    for (const [kind, { label }] of Object.entries(EMAIL_KINDS)) expect(english.get(`emails.kinds.${kind}.label`)).toBe(label);
  });
});
