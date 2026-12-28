import lib from "ae-cvss-calculator";

const METRICS = {
  "3.1": { AV: "NALP", AC: "LH", PR: "NLH", UI: "NR", S: "UC", C: "HLN", I: "HLN", A: "HLN" },
  "4.0": { AV: "NALP", AC: "LH", AT: "NP", PR: "NLH", UI: "NPA", VC: "HLN", VI: "HLN", VA: "HLN", SC: "HLN", SI: "HLN", SA: "HLN" },
} as const satisfies Record<string, Record<string, string>>;

export interface CvssScore {
  /** With the base values only, in their usual order. */
  vector: string;
  score: number;
  severity: "critical" | "high" | "medium" | "low" | "info";
}

/** What a vector amounts to, as Flawtrail counts it. Null unless it is 3.1 or 4.0 with every base value. */
export function cvssScore(text: string): CvssScore | null {
  const [, version, rest] = /^CVSS:(3\.1|4\.0)\/(.{1,300})$/.exec(text.trim().toUpperCase()) ?? [];
  if (!rest) return null;
  const given = new Map(rest.split("/").map((part) => part.split(":") as [string, string]));
  const values = Object.entries(METRICS[version as "3.1"]).map(([k, all]) => [k, given.get(k) ?? "", all] as const);
  if (values.some(([, v, all]) => v.length !== 1 || !all.includes(v))) return null;
  const vector = `CVSS:${version}/${values.map(([k, v]) => `${k}:${v}`).join("/")}`;
  const score = Number((version === "3.1" ? new lib.Cvss3P1(vector) : new lib.Cvss4P0(vector)).calculateScores().base);
  if (Number.isNaN(score)) return null;
  return { vector, score, severity: score >= 9 ? "critical" : score >= 7 ? "high" : score >= 4 ? "medium" : score > 0 ? "low" : "info" };
}
