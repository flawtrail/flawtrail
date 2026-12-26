import { definePlugin } from "@flawtrail/plugin-kit";
import { gather, type Finding } from "./gather.ts";
import { evidenceName, overview, properties, report, writeUp, type Names } from "./pages.ts";

export default definePlugin({
  exporters: {
    async folder({ engagementId }, flawtrail) {
      const all = await gather(flawtrail, engagementId, true);
      const names = fileNames(all.findings);
      const files: ({ path: string; text: string } | { path: string; evidence: string })[] = [
        { path: "README.md", text: `${overview(all, names)}\n${all.report ? "The text of the report is in [report.md](report.md)." : "The report isn't here, because it hasn't been delivered."}\n` },
      ];
      if (all.report) files.push({ path: "report.md", text: report(all.report) });
      for (const f of all.findings) {
        const name = names.get(f)!;
        files.push({ path: `findings/${name}.md`, text: `${properties(f)}\n\n${writeUp(f, 1, { path: "../evidence/", name })}` });
        for (const e of f.evidence ?? []) if (e.fileName) files.push({ path: `evidence/${evidenceName(name, e.fileName)}`, evidence: e.id });
      }
      return { fileName: `${all.engagement.code} Markdown`, files };
    },

    async single({ engagementId }, flawtrail) {
      const all = await gather(flawtrail, engagementId, false);
      return { fileName: all.engagement.code, files: [{ path: "export.md", text: [overview(all), ...all.findings.map((f) => writeUp(f, 2))].join("\n") }] };
    },
  },
});

/**
 * PT-26-014-F07 for every finding. Without the title, so links and Git history
 * survive a new title. Only letters and digits that every system can store,
 * and no two that differ only in case.
 */
function fileNames(findings: Finding[]): Names {
  const taken = new Set<string>();
  const names: Names = new Map();
  for (const f of findings) {
    const base = (f.ref ?? "").replace(/[^\w-]+/g, "-").slice(0, 80) || "finding";
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base}-${n}`;
    taken.add(name.toLowerCase());
    names.set(f, name);
  }
  return names;
}
