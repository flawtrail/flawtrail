import type { Language } from "../document";
import { isGhostwriterReport, readGhostwriter, readGhostwriterLibrary } from "./ghostwriter";
import { TOOL_FINDINGS_MAX, get, isObject, listOf, type ToolFile } from "./shared";
import { readSysreptor, sysreptorFormat } from "./sysreptor";

export { type ToolFile, type ToolFinding } from "./shared";

// What a JSON or CSV file is, by what is in it and not by its name. Null when
// neither tool made it. An error says what is wrong with the file.

/** `languages` are those templates can be in. `textFile` gives the text of evidence that came along, by its path in the report. */
export function readToolJson(text: string, languages: readonly Language[], textFile?: (path: string) => string | undefined): ToolFile | null {
  let json: unknown;
  try {
    json = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("The file is damaged or cut off. Export it again.");
  }
  if (!isObject(json)) return null;
  const read = sysreptorFormat(json) ? () => readSysreptor(json, languages) : isGhostwriterReport(json) ? () => readGhostwriter(json, textFile) : null;
  if (!read) return null;
  if (Math.max(listOf(get(json, "findings")).length, listOf(get(json, "translations")).length) > TOOL_FINDINGS_MAX) throw new Error(TOO_MANY);
  return read();
}

export function readToolCsv(text: string): ToolFile | null {
  const file = readGhostwriterLibrary(text);
  if (file && file.findings.length > TOOL_FINDINGS_MAX) throw new Error(TOO_MANY);
  return file;
}

const TOO_MANY = `There are more than ${TOOL_FINDINGS_MAX.toLocaleString("en")} findings in one file. Export a part of them at a time.`;
