import { composeReport, retested, sampleMetaOf, sampleReportWith, sampleSectionsOf, SAMPLE_SIZES, SAMPLE_STAGES, DEFAULT_TODO_WORDS, todoWords, withAskedFields, type SampleSize, type SampleStage } from "@flawtrail/core";
import type { PrintedReport } from "@flawtrail/renderer/docx";
import type { OwnReport } from "./report-file";
import { SAMPLE_PICTURES } from "./sample-pictures";
import { Problem } from "./say";
import type { WorkingTheme } from "./theme";

/** Which report a theme is shown with. */
export interface Choice {
  /** "own" is the report file somebody gave. */
  sample: SampleSize | "own";
  stage: SampleStage;
  /** Of a sample. A report of one's own says it itself. */
  lang: string;
}

/** The languages the made-up reports are written in. */
export const SAMPLE_LANGS = ["en", "nb"] as const;

/** A choice from what somebody typed, or an address. */
export function choiceOf(said: { sample?: string | null; stage?: string | null; lang?: string | null }, own: boolean): Choice {
  const sample = said.sample || (own ? "own" : "5");
  const stage = said.stage || "final";
  const lang = said.lang || "en";
  if (sample !== "own" && !(SAMPLE_SIZES as readonly number[]).includes(Number(sample))) throw new Problem(`A sample has ${SAMPLE_SIZES.join(", ")} findings, not ${sample}.`);
  if (sample === "own" && !own) throw new Problem("Which report? Give one with --report <file.json>.");
  if (!(SAMPLE_STAGES as readonly string[]).includes(stage)) throw new Problem(`A report is a ${SAMPLE_STAGES.join(", ")}, not ${stage}.`);
  if (!(SAMPLE_LANGS as readonly string[]).includes(lang)) throw new Problem(`The made-up reports are in ${SAMPLE_LANGS.join(" and ")}, not in ${lang}. A report file of your own can be in any language Flawtrail has.`);
  return { sample: sample === "own" ? "own" : (Number(sample) as SampleSize), stage: stage as SampleStage, lang };
}

const VERSIONS: PrintedReport["versions"] = [
  { number: 1, name: "1.0", date: "2026-12-11T12:00:00.000Z", author: "Kari Nordmann", kind: "delivery", note: "" },
  { number: 2, name: "1.1", date: "2027-01-22T12:00:00.000Z", author: "Kari Nordmann", kind: "delivery", note: "" },
];

/** A made-up report, or one's own, in this theme: what the app gives its print view for a real one. */
export function reportIn(theme: Pick<WorkingTheme, "checked">, choice: Choice, own?: OwnReport): PrintedReport {
  const { tokens, components } = theme.checked;
  const { stage } = choice;
  const mine = choice.sample === "own" ? own : undefined;
  const lang = mine?.meta.language ?? choice.lang;
  const made = mine?.data ?? withPictures(sampleReportWith(choice.sample as SampleSize, lang), lang);
  const data = withAskedFields(stage === "retest" && !mine ? retested(made, lang) : made, tokens, lang);
  return {
    content: composeReport(mine?.sections ?? sampleSectionsOf(data, lang), data),
    meta: { ...(mine?.meta ?? sampleMetaOf(data, { lang, stage })), status: stage === "draft" ? "draft" : "final" },
    data,
    tokens,
    components,
    fields: [],
    versions: stage === "draft" ? [] : VERSIONS.slice(0, stage === "retest" ? 2 : 1),
    todoWords: stage === "draft" ? todoWords(DEFAULT_TODO_WORDS) : undefined,
  };
}

/** Screenshots, one wide and one tall: a theme has to hold both. */
function withPictures(data: ReturnType<typeof sampleReportWith>, lang: string): typeof data {
  return {
    ...data,
    findings: data.findings.map((f, i) => {
      const picture = SAMPLE_PICTURES[i];
      return picture ? { ...f, evidence: [...f.evidence, { id: `${f.id}-p`, kind: "image" as const, caption: picture.caption[lang === "nb" ? "nb" : "en"], assetId: picture.id, request: "", response: "", body: "" }] } : f;
    }),
  };
}
