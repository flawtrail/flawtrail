import lib from "ae-cvss-calculator";
import { severityFromScore, type Severity } from "./severity";

// CVSS 3.1 and 4.0 base vectors. Scoring is FIRST's algorithm as implemented
// by the metaeffekt calculator (Apache-2.0); the metric definitions below are
// what the calculator UI shows.

export type CvssVersion = "3.1" | "4.0";

export interface CvssMetric {
  key: string;
  label: string;
  group: string;
  options: { value: string; label: string; help?: string }[];
}

const CIA = () => [
  { value: "H", label: "High" },
  { value: "L", label: "Low" },
  { value: "N", label: "None" },
];

export const CVSS_METRICS: Record<CvssVersion, CvssMetric[]> = {
  "3.1": [
    { key: "AV", label: "Attack vector", group: "Exploitability", options: [
      { value: "N", label: "Network", help: "Reachable across the internet or a routed network" },
      { value: "A", label: "Adjacent", help: "Same physical or logical network segment" },
      { value: "L", label: "Local", help: "Local access or user interaction to run code" },
      { value: "P", label: "Physical", help: "Physical access to the device" },
    ] },
    { key: "AC", label: "Attack complexity", group: "Exploitability", options: [
      { value: "L", label: "Low", help: "Repeatable at will" },
      { value: "H", label: "High", help: "Depends on conditions outside the attacker's control" },
    ] },
    { key: "PR", label: "Privileges required", group: "Exploitability", options: [
      { value: "N", label: "None" },
      { value: "L", label: "Low" },
      { value: "H", label: "High" },
    ] },
    { key: "UI", label: "User interaction", group: "Exploitability", options: [
      { value: "N", label: "None" },
      { value: "R", label: "Required" },
    ] },
    { key: "S", label: "Scope", group: "Exploitability", options: [
      { value: "U", label: "Unchanged" },
      { value: "C", label: "Changed", help: "Affects components beyond the vulnerable one" },
    ] },
    { key: "C", label: "Confidentiality", group: "Impact", options: CIA() },
    { key: "I", label: "Integrity", group: "Impact", options: CIA() },
    { key: "A", label: "Availability", group: "Impact", options: CIA() },
  ],
  "4.0": [
    { key: "AV", label: "Attack vector", group: "Exploitability", options: [
      { value: "N", label: "Network" },
      { value: "A", label: "Adjacent" },
      { value: "L", label: "Local" },
      { value: "P", label: "Physical" },
    ] },
    { key: "AC", label: "Attack complexity", group: "Exploitability", options: [
      { value: "L", label: "Low" },
      { value: "H", label: "High", help: "Security measures such as ASLR must be evaded" },
    ] },
    { key: "AT", label: "Attack requirements", group: "Exploitability", options: [
      { value: "N", label: "None" },
      { value: "P", label: "Present", help: "Needs a race condition, a man-in-the-middle position or similar" },
    ] },
    { key: "PR", label: "Privileges required", group: "Exploitability", options: [
      { value: "N", label: "None" },
      { value: "L", label: "Low" },
      { value: "H", label: "High" },
    ] },
    { key: "UI", label: "User interaction", group: "Exploitability", options: [
      { value: "N", label: "None" },
      { value: "P", label: "Passive" },
      { value: "A", label: "Active" },
    ] },
    { key: "VC", label: "Confidentiality", group: "Vulnerable system", options: CIA() },
    { key: "VI", label: "Integrity", group: "Vulnerable system", options: CIA() },
    { key: "VA", label: "Availability", group: "Vulnerable system", options: CIA() },
    { key: "SC", label: "Confidentiality", group: "Subsequent systems", options: CIA() },
    { key: "SI", label: "Integrity", group: "Subsequent systems", options: CIA() },
    { key: "SA", label: "Availability", group: "Subsequent systems", options: CIA() },
  ],
};

export interface CvssResult {
  version: CvssVersion;
  /** Normalised vector with only the base metrics, in canonical order. */
  vector: string;
  score: number;
  severity: Severity;
}

const PREFIX: Record<CvssVersion, string> = { "3.1": "CVSS:3.1/", "4.0": "CVSS:4.0/" };

export function cvssVersionOf(vector: string): CvssVersion | null {
  if (vector.startsWith(PREFIX["3.1"])) return "3.1";
  if (vector.startsWith(PREFIX["4.0"])) return "4.0";
  return null;
}

/** Metric values of a vector ("AV" → "N"), whatever their order. */
export function parseCvssVector(vector: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of vector.split("/").slice(1)) {
    const [k, v] = part.split(":");
    if (k && v) out[k] = v;
  }
  return out;
}

/** Build a canonical base vector from metric values (missing metrics are left out). */
export function buildCvssVector(version: CvssVersion, values: Record<string, string>): string {
  const parts = CVSS_METRICS[version].filter((m) => values[m.key]).map((m) => `${m.key}:${values[m.key]}`);
  return PREFIX[version] + parts.join("/");
}

/**
 * Score a base vector. Returns null unless every base metric has a valid
 * value. Temporal/threat/environmental metrics are ignored: findings carry the
 * base rating, the organisation's context lives in system criticality.
 */
export function scoreCvss(vector: string | null | undefined): CvssResult | null {
  if (!vector) return null;
  const version = cvssVersionOf(vector.trim());
  if (!version) return null;
  const values = parseCvssVector(vector.trim());
  for (const m of CVSS_METRICS[version]) {
    if (!m.options.some((o) => o.value === values[m.key])) return null;
  }
  const canonical = buildCvssVector(version, values);
  try {
    const calc = version === "3.1" ? new lib.Cvss3P1(canonical) : new lib.Cvss4P0(canonical);
    const score = Number(calc.calculateScores().base);
    if (Number.isNaN(score)) return null;
    return { version, vector: canonical, score, severity: severityFromScore(score) ?? "info" };
  } catch {
    return null;
  }
}
