import { Checks, resourcePlace } from "./cloud.ts";
import { htmlLinks, htmlText } from "./html.ts";
import { type Importer, Issues, oneLine, type Severity, webLinks } from "./issues.ts";
import { at, isObject, type Json, str, strings } from "./json.ts";

// ScoutSuite: scoutsuite_results_<account>.js, JSON after "scoutsuite_results =".
// Every rule lists the resources it flagged, as paths into the configuration of
// the account, which is in the same file. Only names and ids are read from
// there: it also has start scripts and variables, with the passwords in them.
//
// Format: ScoutSuite/core/processingengine.py and ScoutSuite/output/utils.py in
// https://github.com/nccgroup/ScoutSuite

/** ScoutSuite has two levels: red and yellow in its report. */
const LEVELS = new Map<string, Severity>([["danger", "high"], ["warning", "medium"]]);

export const scoutsuite: Importer = async ({ files, includeInformational }, flawtrail) => {
  const issues = new Issues();
  const checks = new Checks();
  let known = false;
  let informational = 0;
  for (const { name } of files) {
    const doc = parse(await flawtrail.files.text(name));
    if (!isObject(doc) || !isObject(doc.services)) continue;
    known = true;
    const account = str(doc.account_id);
    for (const [service, config] of Object.entries(doc.services)) {
      const findings = at(config, "findings");
      if (!isObject(findings)) continue;
      for (const [rule, f] of Object.entries(findings)) {
        // A rule that found nothing is one that passed.
        const items = isObject(f) ? strings(f.items) : [];
        if (!isObject(f) || !items.length) continue;
        const severity = LEVELS.get(str(f.level)) ?? "info";
        if (severity === "info" && !includeInformational) {
          informational++;
          continue;
        }
        for (const path of items) {
          const { rest, ...resource } = resourceAt(config, path);
          const place = resourcePlace({ ...resource, account });
          checks.add(`scoutsuite:${str(doc.provider_code) || "cloud"}:${rule}`, severity, place, oneLine(rest ? `${place}: ${rest}` : place, 1000), () => ({
            title: htmlText(str(f.description)) || rule,
            description: [htmlText(str(f.rationale)), `Found by the ScoutSuite rule ${rule} in ${service}. The evidence lists the resources, with the setting in each that it is about.`].filter(Boolean).join("\n\n"),
            recommendation: htmlText(str(f.remediation)),
            references: [...webLinks(strings(f.references)), ...htmlLinks(`${str(f.rationale)} ${str(f.remediation)}`)],
          }));
        }
      }
    }
  }
  if (!known) throw new Error("There are no results of ScoutSuite in this file. Import scoutsuite_results_….js from the folder scoutsuite-results of the report.");
  checks.into(issues);
  issues.leave(informational, "rule", "ScoutSuite gives them no level");
  return issues.result();
};

function parse(text: string): unknown {
  const from = text.indexOf("{");
  // Other scripts of the report, when somebody packed the whole folder.
  if (from < 0 || !/^\s*(?:scoutsuite_results\s*=\s*)?$/.test(text.slice(0, from))) return null;
  try {
    return JSON.parse(text.slice(from));
  } catch {
    throw new Error("The results aren't valid JSON. If the scan was stopped halfway, let it finish and import the new file.");
  }
}

/**
 * The resource that a path such as "ec2.regions.eu-north-1.vpcs.vpc-1.
 * security_groups.sg-1.rules.ingress" is about: the last one on the way that
 * has a name of its own. The rest says which setting.
 */
function resourceAt(service: unknown, path: string): { id: string; name: string; region: string; rest: string } {
  const [name = "", ...parts] = path.split(".");
  // Some rules are about the whole service, such as a password policy.
  const found = { id: "", name, region: "", rest: parts.join(".") };
  let node = service;
  for (let i = 0; i < parts.length; i++) {
    let key = parts[i]!;
    // Some keys have a dot of their own.
    for (let to = i + 1; at(node, key) === undefined && to < Math.min(parts.length, i + 6); to++) {
      const longer = parts.slice(i, to + 1).join(".");
      if (at(node, longer) === undefined) continue;
      key = longer;
      i = to;
    }
    if (parts[i - 1] === "regions") found.region = key;
    const next = at(node, key);
    // Some reports leave out what a path leads to. Then the path is all there is.
    if (next === undefined && !found.id) return { ...found, name: oneLine(path, 300), rest: "" };
    if (!isObject(next)) break;
    node = next;
    const id = first(next, "arn", "id");
    const name = first(next, "name");
    if ((id || name) && parts[i - 1] !== "regions") Object.assign(found, { id: id || key, name: name || id || key, rest: parts.slice(i + 1).join(".") });
  }
  return found;
}

const first = (o: Json, ...keys: string[]): string => {
  for (const k of keys) if (typeof o[k] === "string" && o[k]) return o[k] as string;
  return "";
};
