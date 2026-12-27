import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { List, Technique } from "../src/list.ts";

// Makes src/attack.json from MITRE's own file. Download enterprise-attack.json
// from https://github.com/mitre-attack/attack-stix-data (about 56 MB, so it
// isn't kept here) and run:
//
//   node plugins/attack/scripts/data.ts <enterprise-attack.json>
//
// Then say in CHANGELOG.md which version of ATT&CK it is.

/** The parts of STIX 2.1 that this reads. */
interface Item {
  type: string;
  id: string;
  name?: string;
  description?: string;
  revoked?: boolean;
  x_mitre_deprecated?: boolean;
  x_mitre_shortname?: string;
  x_mitre_version?: string;
  tactic_refs?: string[];
  kill_chain_phases?: { kill_chain_name: string; phase_name: string }[];
  external_references?: { source_name: string; external_id?: string }[];
}
export interface Bundle {
  objects: Item[];
}

/** Longer than any of MITRE's first sentences so far. */
const LONGEST = 350;
// Not after "e.g." or "i.e.", and not inside "cmd.exe". MITRE sometimes forgets
// the space after a sentence, or starts one with a name in small letters.
const END = /(?<!\b(?:e\.g|i\.e|vs))\.(?=\s+(?:[A-Z`“]|macOS\b)|[A-Z][a-z]+\s|$)/;
/** The first sentence, without sources, links and other markup. */
export function firstSentence(markdown: string): string {
  const text = markdown
    .replace(/\(Citation: [^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<\/?code>/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const end = text.search(END);
  const sentence = (end < 0 ? text : text.slice(0, end + 1)).replace(/`/g, "");
  return sentence.length <= LONGEST ? sentence : `${sentence.slice(0, LONGEST).replace(/\s+\S*$/, "").replace(/[,;:]$/, "")}…`;
}

const idOf = (o: Item) => o.external_references?.find((r) => r.source_name === "mitre-attack")?.external_id;

export function fromStix({ objects }: Bundle): List {
  const kept = objects.filter((o) => !o.revoked && !o.x_mitre_deprecated);
  const byRef = new Map(kept.map((o) => [o.id, o]));
  const matrix = kept.find((o) => o.type === "x-mitre-matrix");
  const version = objects.find((o) => o.type === "x-mitre-collection")?.x_mitre_version;
  const tactics = (matrix?.tactic_refs ?? []).flatMap((ref) => byRef.get(ref) ?? []);
  if (!version || !tactics.length) throw new Error("This isn't enterprise-attack.json: it has no version or no matrix.");
  const short = tactics.map((t) => t.x_mitre_shortname);

  const techniques = kept
    .filter((o) => o.type === "attack-pattern")
    .map((o): Technique => {
      const id = idOf(o);
      const places = (o.kill_chain_phases ?? []).filter((p) => p.kill_chain_name === "mitre-attack").map((p) => short.indexOf(p.phase_name));
      if (!id || !/^T\d{4}(\.\d{3})?$/.test(id) || !o.name || !places.length || places.includes(-1)) throw new Error(`${id ?? o.id} has no number, name or known tactic.`);
      return { id, name: o.name, tactics: places.sort((a, b) => a - b), about: firstSentence(o.description ?? "") };
    })
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  return { domain: "enterprise-attack", version, tactics: tactics.map((t) => ({ id: idOf(t)!, name: t.name! })), techniques };
}

/** One technique on each line, so that a new version is easy to read in Git. */
export function toFile({ tactics, techniques, ...about }: List): string {
  const lines = (list: object[]) => `[\n${list.map((x) => `    ${JSON.stringify(x)}`).join(",\n")}\n  ]`;
  const head = Object.entries(about).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},\n`).join("");
  return `{\n${head}  "tactics": ${lines(tactics)},\n  "techniques": ${lines(techniques)}\n}\n`;
}

if (import.meta.main) {
  const [file] = process.argv.slice(2);
  if (!file) throw new Error("Say where enterprise-attack.json is.");
  const list = fromStix(JSON.parse(readFileSync(file, "utf8")) as Bundle);
  const text = toFile(list);
  writeFileSync(fileURLToPath(new URL("../src/attack.json", import.meta.url)), text);
  console.log(`ATT&CK ${list.version}: ${list.techniques.length} techniques in ${list.tactics.length} tactics, ${Math.round(text.length / 1024)} kB.`);
}
