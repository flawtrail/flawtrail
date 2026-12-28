// CVSS in words, for showing where two vectors differ.

type Metric = readonly [name: string, values: Record<string, string>];
const YES: Record<string, string> = { N: "None", L: "Low", H: "High" };
const REACH = { N: "Network", A: "Adjacent", L: "Local", P: "Physical" };
const V31: Record<string, Metric> = {
  AV: ["Attack vector", REACH],
  AC: ["Attack complexity", YES],
  PR: ["Privileges required", YES],
  UI: ["User interaction", { N: "None", R: "Required" }],
  S: ["Scope", { U: "Unchanged", C: "Changed" }],
  C: ["Confidentiality", YES],
  I: ["Integrity", YES],
  A: ["Availability", YES],
};
const V40: Record<string, Metric> = {
  AV: ["Attack vector", REACH],
  AC: ["Attack complexity", YES],
  AT: ["Attack requirements", { N: "None", P: "Present" }],
  PR: ["Privileges required", YES],
  UI: ["User interaction", { N: "None", P: "Passive", A: "Active" }],
  VC: ["Confidentiality", YES],
  VI: ["Integrity", YES],
  VA: ["Availability", YES],
  SC: ["Confidentiality, other systems", YES],
  SI: ["Integrity, other systems", { ...YES, S: "Safety" }],
  SA: ["Availability, other systems", { ...YES, S: "Safety" }],
};
const read = (vector: string) => Object.fromEntries(vector.split("/").map((part) => part.split(":") as [string, string]));

/** Every base value in both, or null when the two are of different versions. */
export function compare(theirs: string, ours: string): { name: string; theirs: string; ours: string }[] | null {
  const [a, b] = [read(theirs), read(ours)];
  if (a.CVSS !== b.CVSS) return null;
  return Object.entries(a.CVSS === "4.0" ? V40 : V31).map(([key, [name, values]]) => ({ name, theirs: values[a[key]!] ?? "?", ours: values[b[key]!] ?? "?" }));
}
