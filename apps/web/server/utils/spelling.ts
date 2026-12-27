import { localeOf, matchLanguage } from "@flawtrail/i18n";
import { z } from "zod";
import type { SpellingIssue, SpellingKind } from "@flawtrail/core";
import { isPentestTerm } from "./pentest-vocabulary";

// Spelling and grammar checks by a LanguageTool server the operator runs
// (LANGUAGETOOL_URL). It reads report text, so where that text goes is never
// up to the browser, and neither the text nor the server's own errors are
// logged or passed on.

/**
 * What LanguageTool checks. It has no Norwegian, for one: such texts keep the
 * browser's own spell checker. British English accepts both "organise" and "organize".
 */
const CHECKED = ["ar", "ast-ES", "be-BY", "br-FR", "ca-ES", "da-DK", "de-DE", "de-AT", "de-CH", "el-GR", "en-GB", "en-US", "eo", "es", "fa", "fr", "ga-IE", "gl-ES", "it", "ja-JP", "km-KH", "nl", "pl-PL", "pt-PT", "pt-BR", "ro-RO", "ru-RU", "sk-SK", "sl-SI", "sv", "ta-IN", "tl-PH", "uk-UA", "zh-CN"];
export const checkedAs = (language: string): string | null => matchLanguage(localeOf(language), CHECKED);

/** Rules that fight how reports are written: "organization" for "organisation", "ID" for "an object id". */
const NOISE = { disabledCategories: "BRE_STYLE_OXFORD_SPELLING", disabledRules: "ID_CASING" };

const TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_REPLACEMENTS = 5;

/** The check address on the operator's server, or null when the setting is empty or not a web address. */
export function spellingEndpoint(setting: string | undefined): URL | null {
  if (!setting?.trim()) return null;
  try {
    const url = new URL("v2/check", `${setting.trim().replace(/\/+$/, "")}/`);
    if (url.protocol === "http:" || url.protocol === "https:") return url;
  } catch {
    // Reported below.
  }
  console.warn("[spelling] LANGUAGETOOL_URL is not an http(s) address: spelling checks are off.");
  return null;
}

const endpoint = spellingEndpoint(process.env.LANGUAGETOOL_URL);

/** The languages that can be checked here; empty when no server is set up. */
export function spellingLanguages(): string[] {
  return endpoint ? languages().map((l) => l.code).filter(checkedAs) : [];
}

const answerSchema = z.object({
  matches: z.array(
    z.object({
      offset: z.number().int().nonnegative(),
      length: z.number().int().positive(),
      message: z.string(),
      shortMessage: z.string().default(""),
      replacements: z.array(z.object({ value: z.string() })).default([]),
      rule: z.object({ id: z.string(), issueType: z.string().default(""), category: z.object({ id: z.string() }).optional() }),
    }),
  ),
});

function kindOf(rule: { issueType: string; category?: { id: string } }): SpellingKind {
  // The category decides: LanguageTool also types "a issue" as a misspelling.
  if (rule.category?.id === "TYPOS") return "spelling";
  return rule.issueType === "style" ? "style" : "grammar";
}

/** LanguageTool's answer about `text`, cut down to what the editor shows. Throws when it isn't one. */
export function spellingIssues(text: string, answer: unknown): SpellingIssue[] {
  const issues: SpellingIssue[] = [];
  for (const m of answerSchema.parse(answer).matches) {
    if (m.offset + m.length > text.length) continue;
    const kind = kindOf(m.rule);
    if (kind === "spelling" && isPentestTerm(text.slice(m.offset, m.offset + m.length))) continue;
    // List items and table cells often start in lower case on purpose.
    if (m.rule.id === "UPPERCASE_SENTENCE_START" && (m.offset === 0 || text.slice(0, m.offset).endsWith("\n\n"))) continue;
    issues.push({
      offset: m.offset,
      length: m.length,
      kind,
      rule: m.rule.id.slice(0, 100),
      label: m.shortMessage.slice(0, 80),
      message: m.message.slice(0, 400),
      replacements: m.replacements.map((r) => r.value).filter((v) => v && v.length <= 200).slice(0, MAX_REPLACEMENTS),
    });
  }
  return issues;
}

/** Reads a response, giving up when it is larger than any real answer. */
async function readLimited(res: Response): Promise<string> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out + decoder.decode();
    size += value.byteLength;
    if (size > MAX_RESPONSE_BYTES) {
      void reader.cancel();
      throw new Error("answer too large");
    }
    out += decoder.decode(value, { stream: true });
  }
}

export async function checkSpelling(text: string, language: string): Promise<SpellingIssue[]> {
  const code = checkedAs(language);
  if (!endpoint || !code) throw createError({ statusCode: 409, statusMessage: "Spelling checks aren't set up for this language." });
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      body: new URLSearchParams({ text, language: code, ...NOISE }),
    });
    if (!res.ok) throw new Error(`status ${res.status}`);
    return spellingIssues(text, JSON.parse(await readLimited(res)));
  } catch (e) {
    // The kind of failure only: messages can quote the text that was checked.
    console.warn("[spelling] check failed:", e instanceof Error ? e.name : "unknown error");
    throw createError({ statusCode: 502, statusMessage: "The spelling checker didn't answer." });
  }
}
