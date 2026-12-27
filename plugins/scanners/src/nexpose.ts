import { xmlAttr, xmlText, type XmlNode } from "@flawtrail/plugin-kit";
import { tidy } from "./html.ts";
import { type About, cveLinks, type Importer, Issues, oneLine, place, severityOf, vectorOf, webLinks } from "./issues.ts";
import { all, readXml, textOf } from "./xml.ts";

// Rapid7 InsightVM and Nexpose: the report "XML Export 2.0". Each host lists the
// tests that found something, and the texts are in a list of their own.
//
// Format: https://docs.rapid7.com/insightvm/xml-export-20-and-other-xml-formats/

/** What the result of a test says. Everything else means that nothing was found. */
const FOUND = new Map([
  ["vulnerable-exploited", "InsightVM used the weakness to prove it."],
  ["vulnerable-version", "InsightVM saw a version that has this problem. It compared versions and didn't use the weakness."],
  ["vulnerable-potential", "InsightVM isn't sure about this one (a potential vulnerability). Check it by hand."],
  ["vulnerable", ""],
]);

export const nexpose: Importer = ({ text, includeInformational }, flawtrail) => {
  const root = readXml(flawtrail, formatted(text)).NexposeReport?.[0];
  if (!root) throw new Error("This isn't an InsightVM or Nexpose report that can be read. Export the report in the format XML Export 2.0.");
  const definitions = new Map(all(root, "VulnerabilityDefinitions", "vulnerability").map((d) => [xmlAttr(d, "id").toLowerCase(), d]));
  const hosts = all(root, "nodes", "node");
  if (hosts.length && !definitions.size) throw new Error("The descriptions of the vulnerabilities are missing in this file. Export the report in the format XML Export 2.0.");

  const issues = new Issues();
  const left = { broken: 0, informational: 0, accepted: 0 };
  for (const host of hosts) {
    const name = xmlText(all(host, "names", "name")[0]).trim();
    const found = [
      { port: "", tests: all(host, "tests", "test") },
      ...all(host, "endpoints", "endpoint").map((e) => ({ port: `${xmlAttr(e, "port")}/${xmlAttr(e, "protocol")}`, tests: [...all(e, "tests", "test"), ...all(e, "services", "service", "tests", "test")] })),
    ];
    for (const { port, tests } of found) {
      const where = place(xmlAttr(host, "address"), port, name);
      for (const test of tests) {
        const status = xmlAttr(test, "status").toLowerCase();
        if (status.startsWith("exception-vulnerable")) {
          left.accepted++;
          continue;
        }
        const how = FOUND.get(status);
        if (how === undefined) continue;
        const id = xmlAttr(test, "id").toLowerCase();
        const d = definitions.get(id);
        const score = parseFloat(xmlAttr(d, "severity") || xmlAttr(d, "cvssScore"));
        if (!id || !d || !Number.isFinite(score)) left.broken++;
        else if (score <= 0 && !includeInformational) left.informational++;
        else {
          const cvss = xmlAttr(d, "cvssVector");
          const key = xmlAttr(test, "key");
          const notes = [how, `Severity: ${score} of 10`, cvss && `CVSS: ${xmlAttr(d, "cvssScore")} ${cvss}`, key && `Where: ${key}`].filter(Boolean).map((n) => oneLine(n, 500));
          issues.add(`nexpose:${id}`, {
            severity: severityOf(score),
            confidence: status === "vulnerable-potential" ? "tentative" : undefined,
            where: [where],
            evidence: [{ caption: where, text: `${notes.join("\n")}\n\n${fold(xmlText(test))}` }],
          }, () => about(d, id));
        }
      }
    }
  }
  if (!hosts.length) issues.warn("The report has no hosts.");
  issues.leave(left.informational, "result", "severity 0. Include informational issues to import them");
  issues.leave(left.accepted, "result", "there is an exception for it in InsightVM");
  issues.leave(left.broken, "result", "its description is missing");
  return issues.result();
};

function about(d: XmlNode, id: string): About {
  const refs = all(d, "references", "reference").map((r) => ({ source: xmlAttr(r, "source").toUpperCase(), id: xmlText(r).trim() }));
  const advisories = [...new Set(refs.filter((r) => !/^(?:CVE|URL|BID|OSVDB|XF)$/.test(r.source)).map((r) => oneLine(r.id, 60)).filter(Boolean))];
  const exploits = [...new Set(all(d, "exploits", "exploit").map((e) => oneLine(xmlAttr(e, "title"), 120)).filter(Boolean))];
  // Which attribute has the newer vector isn't documented, so any will do.
  const vectors = Object.entries(typeof d === "string" ? {} : d).flatMap(([k, v]) => (k.startsWith("@") && typeof v === "string" ? vectorOf(v) ?? [] : []));
  return {
    title: oneLine(xmlAttr(d, "title")) || id,
    description: [
      fold(textOf(d, "description")),
      exploits.length && `Public exploits are known: ${exploits.slice(0, 5).join("; ")}${exploits.length > 5 ? ` and ${exploits.length - 5} more` : ""}.`,
      advisories.length && `Advisories: ${advisories.slice(0, 10).join(", ")}${advisories.length > 10 ? ` and ${advisories.length - 10} more` : ""}`,
    ].filter(Boolean).join("\n\n"),
    recommendation: fold(textOf(d, "solution")),
    cvss: vectors.sort().at(-1),
    references: [...cveLinks(refs.filter((r) => r.source === "CVE").map((r) => r.id).join(" ")), ...webLinks(refs.filter((r) => r.source === "URL").map((r) => r.id))],
  };
}

// ── Formatting ──

// Texts have paragraphs, lists and links as elements between the words. Read as
// XML, the order of words and elements is lost, so they become characters that
// no text has before that.
const BREAK = "\ue000";
const ITEM = "\ue001";
const PRE = "\ue002";
const END = "\ue003";
// An attribute can have a > in it.
const QUOTED = `"[^"<]*"|'[^'<]*'`;
const LINK = new RegExp(`<URLLink((?:\\s(?:[^<>"'/]|${QUOTED})*)?)(?:/>|>([^<]*)</URLLink>)`, "g");
const TAG = new RegExp(`<(/?)(ContainerBlockElement|Paragraph|UnorderedList|OrderedList|ListItem|Table|TableRow|TableCell|URLLink)((?:\\s(?:[^<>"']|${QUOTED})*)?)>`, "g");

function formatted(text: string): string {
  const open: string[] = [];
  return text
    .replace(/[\ue000-\ue003]/g, "")
    .replace(LINK, (_, attributes: string, inside = "") => {
      const url = /LinkURL\s*=\s*["']([^"']*)/.exec(attributes)?.[1] ?? "";
      const title = (inside || /LinkTitle\s*=\s*["']([^"']*)/.exec(attributes)?.[1] || "").trim();
      return title && title !== url ? `${title} (${url})` : url;
    })
    .replace(TAG, (tag, closing: string, name: string, attributes: string) => {
      if (name === "ListItem") return closing ? BREAK : ITEM;
      if (name !== "Paragraph" || tag.endsWith("/>")) return BREAK;
      if (closing) return open.pop() ?? BREAK;
      const pre = /preformat\s*=\s*["']true/i.test(attributes);
      open.push(pre ? END : BREAK);
      return pre ? PRE : BREAK;
    });
}

/** The text with its lines again. What isn't preformatted is broken anywhere in the file. */
const fold = (text: string): string =>
  tidy(
    text
      .split(/\ue002([^\ue003]*)\ue003/)
      .map((part, i) => (i % 2 ? `\n${part.replace(/^\n|\s+$/g, "")}\n` : part.replace(/\s+/g, " ").replace(/ ?\ue001[ \ue000]*/g, "\n- ").replace(/ ?\ue000 ?/g, "\n\n")))
      .join("")
      .replace(/[\ue000-\ue003]/g, " "),
  );
