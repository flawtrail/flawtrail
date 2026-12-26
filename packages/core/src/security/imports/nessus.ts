import type { Severity } from "../severity";
import { textToDoc } from "./html";
import { Group, cveLink, cweOf, finish, normaliseCvss } from "./util";
import { ImportError, type ImportOptions, type ImportResult } from "./types";
import { arr, attr, obj, parseXml, textOf } from "./xml";

// Nessus .nessus (v2). Grouped by plugin across every host: an infrastructure
// finding is "SMB signing not required" with the list of hosts and ports it
// was seen on, not one finding per host. Plugin output per host becomes
// evidence. Severity 0 ("None") items are scan information, not findings:
// they are skipped unless asked for.

const BY_NUMBER: Severity[] = ["info", "low", "medium", "high", "critical"];
const BY_RISK: Record<string, Severity> = { none: "info", low: "low", medium: "medium", high: "high", critical: "critical" };

export function parseNessus(text: string, opts: ImportOptions): ImportResult {
  const { root, doc } = parseXml(text, "Nessus export");
  if (root !== "NessusClientData_v2") throw new ImportError("This doesn't look like a Nessus export. Export the scan as .nessus (format v2).");
  const warnings: string[] = [];
  let skipped = 0;
  let informational = 0;
  const groups = new Map<string, Group>();
  const reports = arr(obj(doc.NessusClientData_v2).Report);
  let items = 0;

  for (const report of reports) {
    for (const hostRaw of arr(obj(report).ReportHost)) {
      const hostName = attr(hostRaw, "name");
      const tags = arr(obj(obj(hostRaw).HostProperties).tag);
      const fqdn = textOf(tags.find((t) => attr(t, "name") === "host-fqdn")).trim();
      for (const itemRaw of arr(obj(hostRaw).ReportItem)) {
        items++;
        const item = obj(itemRaw);
        const pluginId = attr(itemRaw, "pluginID");
        const n = Number(attr(itemRaw, "severity"));
        const severity = (Number.isInteger(n) && n >= 0 && n <= 4 ? BY_NUMBER[n] : undefined) ?? BY_RISK[textOf(item.risk_factor).trim().toLowerCase()];
        if (!pluginId || !severity) {
          skipped++;
          continue;
        }
        if (severity === "info" && !opts.includeInformational) {
          skipped++;
          informational++;
          continue;
        }
        let g = groups.get(pluginId);
        if (!g) {
          g = new Group(pluginId, "");
          g.title = attr(itemRaw, "pluginName") || textOf(item.plugin_name).trim() || `Nessus plugin ${pluginId}`;
          const synopsis = textOf(item.synopsis).trim();
          const description = textOf(item.description).trim();
          g.description = synopsis || description ? textToDoc([synopsis, description].filter(Boolean).join("\n\n")) : null;
          const solution = textOf(item.solution).trim();
          g.recommendation = solution && solution.toLowerCase() !== "n/a" ? textToDoc(solution) : null;
          g.cvssVector = normaliseCvss(textOf(item.cvss3_vector)) || normaliseCvss(textOf(item.cvss4_vector));
          const xrefs = arr(item.xref).map(textOf);
          g.cwe = cweOf([...arr(item.cwe).map(textOf), ...xrefs.filter((x) => /^cwe:/i.test(x))]);
          g.references.push(
            ...arr(item.cve).map((c) => cveLink(textOf(c).trim())),
            ...textOf(item.see_also).split(/\s+/).filter((s) => /^https?:\/\//i.test(s)),
          );
          groups.set(pluginId, g);
        }
        g.rate(severity);
        const port = attr(itemRaw, "port");
        const proto = attr(itemRaw, "protocol") || "tcp";
        const where = port && port !== "0" ? `${hostName}:${port}/${proto}` : hostName;
        const label = fqdn && fqdn !== hostName ? `${where} (${fqdn})` : where;
        g.addAffected(label);
        const output = textOf(item.plugin_output).trim();
        if (output) g.addEvidence({ kind: "text", caption: label, body: output });
      }
    }
  }
  if (!items) warnings.push("The export contains no scan results.");
  if (informational) warnings.push(`${informational} informational item${informational === 1 ? " was" : "s were"} left out.`);
  return finish("nessus", groups.values(), opts, skipped, warnings);
}
