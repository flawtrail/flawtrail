import { xmlAttr, xmlText, type XmlNode } from "@flawtrail/plugin-kit";
import { htmlLinks, htmlText } from "./html.ts";
import { type About, cweOf, oneLine, page, vectorOf } from "./issues.ts";
import type { QualysResult } from "./qualys-result.ts";
import { all, child, textOf } from "./xml.ts";

// Qualys WAS, the scanner for web applications. A report on a scan has its
// results in RESULTS, one on applications has them in RESULTS/WEB_APPLICATION.
//
// Format: https://docs.qualys.com/en/was/api/appendix.htm

export function* fromWas(report: XmlNode): Generator<QualysResult> {
  const details = new Map(all(report, "GLOSSARY", "QID_LIST", "QID").map((d) => [textOf(d, "QID"), d]));
  for (const results of all(report, "RESULTS").flatMap((r) => [r, ...all(r, "WEB_APPLICATION")])) {
    const lists = [["VULNERABILITY_LIST", "VULNERABILITY"], ["SENSITIVE_CONTENT_LIST", "SENSITIVE_CONTENT"], ["INFORMATION_GATHERED_LIST", "INFORMATION_GATHERED"]] as const;
    for (const [list, entry] of lists) {
      for (const v of all(results, list, entry)) {
        const qid = textOf(v, "QID");
        const d = details.get(qid);
        const where = page(textOf(v, "URL") || textOf(results, "URL"));
        const parameter = oneLine(textOf(v, "PARAM"));
        const payloads = all(v, "PAYLOADS", "PAYLOAD");
        const sensitive = entry === "SENSITIVE_CONTENT";
        const steps = all(v, "ACCESS_PATH", "URL").map((u) => page(xmlText(u)));
        yield {
          qid,
          level: Number(textOf(d, "SEVERITY")),
          kind: /fixed/i.test(textOf(v, "STATUS")) || /^true$/i.test(textOf(v, "IGNORED")) ? "settled" : entry === "INFORMATION_GATHERED" ? "information" : /potential/i.test(textOf(d, "CATEGORY")) ? "potential" : "confirmed",
          where,
          caption: parameter ? `${where} (${parameter})` : where,
          notes: [
            parameter && `Parameter: ${parameter}`,
            !sensitive && textOf(payloads[0], "PAYLOAD") && `Payload: ${textOf(payloads[0], "PAYLOAD")}`,
            payloads.length > 1 && `Qualys tried ${payloads.length} payloads that worked. This is the first.`,
            steps.length > 0 && `Way there: ${steps.slice(0, 10).join(", ")}`,
            sensitive && "Qualys found sensitive content here. It wasn't imported: open the page, or the report in Qualys, to see it.",
          ],
          seen: value(child(v, "DATA")),
          ...(sensitive ? {} : traffic(payloads[0])),
          about: () => about(d),
        };
      }
    }
  }
}

function traffic(payload: XmlNode | undefined): { request?: string; response?: string } {
  const sent = child(payload, "REQUEST");
  const got = child(payload, "RESPONSE");
  const url = textOf(sent, "URL");
  const headers = all(sent, "HEADERS", "HEADER").map((h) => `${textOf(h, "key")}: ${textOf(h, "value")}`);
  return {
    request: url && [`${textOf(sent, "METHOD") || "GET"} ${url}`, ...headers, "", value(child(sent, "BODY"))].join("\n"),
    response: value(child(got, "CONTENTS")) || value(child(got, "EVIDENCE")),
  };
}

function about(d: XmlNode | undefined): About {
  const score = (version: string) => textOf(child(d, `${version}_SCORE`), `${version}_BASE`) || textOf(d, `${version}_BASE`);
  return {
    title: oneLine(htmlText(textOf(d, "TITLE"))),
    description: [htmlText(textOf(d, "DESCRIPTION")), textOf(d, "OWASP") && `OWASP: ${oneLine(textOf(d, "OWASP"))}`].filter(Boolean).join("\n\n"),
    impact: htmlText(textOf(d, "IMPACT")),
    recommendation: htmlText(textOf(d, "SOLUTION")),
    cwe: cweOf(textOf(d, "CWE")),
    cvss: vectorOf(score("CVSS4")) ?? vectorOf(score("CVSS3")),
    references: htmlLinks(textOf(d, "SOLUTION")),
  };
}

/** More than anybody reads, and a whole number of bytes. */
const MAX_BASE64 = 80_000;

/** The text of an element, which Qualys often writes in base64. */
function value(node: XmlNode | undefined): string {
  const text = xmlText(node).trim();
  if (xmlAttr(node, "base64") !== "true") return text;
  const all64 = text.replace(/\s+/g, "");
  let bytes: string;
  try {
    bytes = atob(all64.slice(0, MAX_BASE64));
  } catch {
    return "";
  }
  // A letter that was cut in two at the end.
  if (all64.length > MAX_BASE64) bytes = `${bytes.replace(/[\xc0-\xff][\x80-\xbf]*$/, "")}\n[cut]`;
  try {
    return decodeURIComponent(bytes.replace(/[%\x80-\xff]/g, (c) => `%${c.charCodeAt(0).toString(16)}`));
  } catch {
    // A page in an older encoding. Read as Latin-1, most of it is right.
    return bytes;
  }
}
