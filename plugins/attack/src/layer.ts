import type { Cell, Column } from "./cover.ts";
import { find, LIST, parentOf } from "./list.ts";

// A layer for the ATT&CK Navigator, MITRE's own page for looking at the matrix:
// https://github.com/mitre-attack/attack-navigator/blob/master/layers/spec/v4.5/layerformat.md

export function layer(engagement: { code: string; title: string; url: string }, columns: Column[]): string {
  const cells = new Map<string, Cell>(columns.flatMap((c) => c.cells.map((x) => [x.id, x])));
  const most = Math.max(1, ...[...cells.values()].map((c) => c.findings.length));
  // A technique only opens in the matrix when it is told to.
  const parents = [...new Set([...cells.keys()].map(parentOf))].filter((id) => [...cells.keys()].some((x) => x.startsWith(`${id}.`)));
  const techniques = [...new Set([...cells.keys(), ...parents])].sort().map((id) => {
    const found = cells.get(id)?.findings ?? [];
    return {
      techniqueID: id,
      enabled: true,
      ...(found.length && { score: found.length, comment: found.map((f) => [f.ref, f.title].filter(Boolean).join(" ")).join("\n").slice(0, 4000) }),
      ...(parents.includes(id) && { showSubtechniques: true }),
    };
  });
  // The Navigator leaves out what its version of ATT&CK doesn't have, and doesn't say so.
  const version = LIST.version.split(".")[0]!;
  const gone = [...cells.values()].filter((c) => !find(c.id)).map((c) => `${c.id} ${c.name}`);
  const about = [`Techniques behind the findings of ${engagement.code}. The score is the number of findings.`, ...(gone.length ? [`Not shown, because ATT&CK ${version} no longer has them: ${gone.join(", ")}.`] : [])];
  return `${JSON.stringify(
    {
      name: `${engagement.code} ${engagement.title}`.slice(0, 200),
      versions: { attack: version, navigator: "5.1.0", layer: "4.5" },
      domain: LIST.domain,
      description: about.join(" "),
      sorting: 0,
      hideDisabled: false,
      techniques,
      gradient: { colors: ["#dcd6fb", "#6046d8"], minValue: 1, maxValue: Math.max(2, most) },
      metadata: [{ name: "Engagement", value: engagement.url }],
      showTacticRowBackground: false,
      selectTechniquesAcrossTactics: true,
      selectSubtechniquesWithParent: false,
    },
    null,
    2,
  )}\n`;
}
