import { xmlAttr } from "@flawtrail/plugin-kit";
import { type About, cveLinks, cweOf, type Importer, Issues, oneLine, page, type Severity, webLinks } from "./issues.ts";
import { isObject, type Json, jsonObjects, str } from "./json.ts";
import { all, readXml, textOf } from "./xml.ts";
import { withoutSecrets } from "./secrets.ts";

// Nikto, as JSON or XML. Nikto doesn't rate what it finds and has only one
// sentence for each, so most is low, and what is solved together is one finding.
//
// Format: nikto_report_json.plugin and nikto_report_xml.plugin in
// https://github.com/sullo/nikto. Version 2.5 and older write JSON by hand, and
// leave out what belongs between two servers.

interface Item {
  id: string;
  /** "www.example.com:443" */
  server: string;
  method: string;
  path: string;
  message: string;
  references: string;
}

export const nikto: Importer = ({ text, includeInformational }, flawtrail) => {
  const issues = new Issues();
  const items = text.trimStart().startsWith("<") ? fromXml(readXml(flawtrail, text)) : fromJson(text, issues);
  let informational = 0;
  let broken = 0;
  for (const item of items) {
    if (!item.id || !item.message) {
      broken++;
      continue;
    }
    // Older versions start with the page, and with a number of a list that is gone.
    let message = item.message.replace(/^OSVDB-\d+: */, "").trim();
    if (item.path && message.startsWith(`${item.path}: `)) message = message.slice(item.path.length + 2);
    if (INFORMATION.test(message) && !includeInformational) {
      informational++;
      continue;
    }
    const { rule, severity = "low", about } = topicOf(item.id, message);
    const where = page(item.server + item.path);
    const seen = `${[item.method, item.path].filter(Boolean).join(" ") || item.server}: ${message}`;
    issues.add(`nikto:${rule}`, { severity, where: [where], evidence: [{ caption: where, text: seen }], references: [...cveLinks(`${message} ${item.references}`), ...webLinks(item.references.split(/[\s,]+/))] }, () => ({ cwe: cweOf(/CWE-\d+/i.exec(item.references)?.[0] ?? ""), ...about() }));
  }
  if (!items.length) issues.warn("Nikto found nothing.");
  issues.leave(informational, "result", "for information only. Include informational issues to import them");
  issues.leave(broken, "result", "its number or text is missing");
  return issues.result();
};

// ── Reading ──

function fromXml(doc: ReturnType<typeof readXml>): Item[] {
  // Files of older versions can have the inner element twice.
  const scans = [...(doc.niktoscans ?? []).flatMap((s) => all(s, "niktoscan")), ...(doc.niktoscan ?? [])].flatMap((s) => [s, ...all(s, "niktoscan")]);
  if (!scans.length && !doc.niktoscans) throw new Error("This isn't a Nikto file. Run Nikto with -Format xml -output scan.xml and import scan.xml.");
  return scans.flatMap((s) => all(s, "scandetails")).flatMap((d) => {
    const name = xmlAttr(d, "targethostname") || xmlAttr(d, "targetip");
    const server = oneLine(`${name}:${xmlAttr(d, "targetport")}`);
    return all(d, "item").map((i) => ({ id: xmlAttr(i, "id"), server, method: xmlAttr(i, "method"), path: textOf(i, "uri"), message: textOf(i, "description"), references: textOf(i, "references") }));
  });
}

function fromJson(text: string, issues: Issues): Item[] {
  const repaired = text.replace(/\]\s*\{\s*"host"\s*:/g, ']}{"host":');
  const items: Item[] = [];
  let known = false;
  for (const host of jsonObjects(repaired, () => issues.warn("The file stops halfway, so the scan isn't complete."))) {
    if (!Array.isArray(host.vulnerabilities)) continue;
    known = true;
    const server = oneLine(`${str(host.host) || str(host.ip)}:${str(host.port)}`);
    for (const v of host.vulnerabilities as unknown[]) {
      const i: Json = isObject(v) ? v : {};
      items.push({ id: str(i.id), server, method: str(i.method), path: str(i.url), message: str(i.msg), references: str(i.references) });
    }
  }
  if (!known) throw new Error("There are no results of Nikto in this file. If the scan was stopped halfway, let it finish. The XML of Nikto (-Format xml) works too.");
  return items;
}

// ── Topics ──

/** What Nikto notices without a problem in it. */
const INFORMATION = /^(?:Allowed HTTP Methods: |Uncommon header|Retrieved (?:the )?[\w-]+ header|Link header|Clacks|An alt-svc header|Server banner (?:has )?changed|No CGI Directories|Root page |Multiple index files|Platform: |.{0,60}\bCloudflare\b|A CSP report-)/i;

interface Topic {
  rule: string;
  severity?: Severity;
  /** Only made for the first of each. A scan can have thousands. */
  about: () => About;
}

/** What is said about the same thing in many words, or under many numbers. */
const TOPICS: (Omit<Topic, "about"> & { says: RegExp; about: About })[] = [
  {
    says: /^Default account found|^Blank credentials found/i,
    rule: "default-account",
    severity: "high",
    about: {
      title: "Default password still works",
      description: "Nikto logged in with a user name and password that a product is delivered with, or without any. They are in its manual, so anyone can do the same. The evidence says where; the password itself wasn't imported.",
      recommendation: "Change the password, and only let administrators reach the login.",
      cwe: 1392,
    },
  },
  {
    says: /security header missing|(?:X-Frame-Options|X-XSS-Protection|X-Content-Type-Options|Strict-Transport-Security|Content-Security-Policy|Referrer-Policy|Permissions-Policy|Expect-CT)\b.{0,60} (?:is not|not) (?:present|set|defined)/i,
    rule: "security-headers",
    about: {
      title: "Security headers are missing",
      description: "The web server doesn't send headers that tell a browser to be stricter, such as Content-Security-Policy, Strict-Transport-Security, X-Content-Type-Options or X-Frame-Options. The evidence says which. Without them, other weaknesses are easier to use.",
      recommendation: "Set the headers in the web server or in front of it, for every answer. Start Content-Security-Policy in report-only mode.",
      cwe: 693,
      references: ["https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html"],
    },
  },
  {
    says: /^Cookie .{1,200} created without the /i,
    rule: "cookie-flags",
    about: {
      title: "Cookies without Secure or HttpOnly",
      description: "Cookies are set without the flag Secure, which keeps them off connections without encryption, or HttpOnly, which keeps scripts from reading them. That matters for every cookie that keeps somebody signed in.",
      recommendation: "Set Secure, HttpOnly and SameSite on cookies for sessions. Others need them only when a script has no use for them.",
      cwe: 614,
    },
  },
  {
    says: /directory indexing/i,
    rule: "directory-listing",
    about: {
      title: "Web server lists its folders",
      description: "The web server shows what is in a folder when there is no start page. Files that nobody links to, such as backups and old versions, are then easy to find.",
      recommendation: "Turn off directory listing, and remove files that shouldn't be public.",
      cwe: 548,
    },
  },
  {
    says: /'(?:PUT|DELETE|PATCH|MOVE|CONNECT|PROPFIND|TRACE|TRACK)' (?:method|\(|is|HTTP)|\b(?:TRACE|TRACK)\b.{0,40}(?:active|enabled)|WebDAV (?:is )?enabled/i,
    rule: "http-methods",
    about: {
      title: "Web server allows risky HTTP methods",
      description: "The server says that it accepts methods such as PUT, DELETE or TRACE. An API may need some of them; a web site usually doesn't.",
      recommendation: "Turn off the methods that nothing uses, and check that the others need a login.",
      cwe: 650,
    },
  },
  {
    says: /(?:might|may) be interesting|^Admin login page|login page\/section found/i,
    rule: "interesting",
    about: {
      title: "Pages and files that may not be meant for everyone",
      description: "Nikto got an answer for addresses that are often forgotten: administration, backups, tests and examples. It only checked that they are there. Look at each of them.",
      recommendation: "Remove what nobody uses, and only let the right people reach the rest.",
      cwe: 552,
    },
  },
];

function topicOf(id: string, message: string): Topic {
  if (INFORMATION.test(message)) return { rule: "information", severity: "info", about: () => ({ title: "What Nikto noticed", description: "Headers, methods and pages that Nikto lists without a problem in them." }) };
  const topic = TOPICS.find((t) => t.says.test(message));
  if (topic) return { ...topic, about: () => topic.about };
  const outdated = /^(.{1,100}?) appears to be outdated/i.exec(message)?.[1];
  if (outdated)
    return {
      rule: `outdated:${outdated.split(/[/ ]/, 1)[0]!.toLowerCase()}`,
      about: () => ({
        title: `${outdated.split("/", 1)[0]} is out of date`,
        description: "Nikto compared the version that the server shows with a list. Nothing was tested, and many distributions fix problems without changing the version. The evidence has the version that Nikto knows as the newest.",
        recommendation: "Check the installed package against the supplier's advisories, and update it.",
        cwe: 1104,
      }),
    };
  return {
    rule: id,
    about: () => {
      const words = withoutSecrets(message);
      return {
        // Its first sentence.
        title: oneLine(words.split(/(?<=[a-z)"'])[.:] /, 1)[0]!.replace(/\.$/, ""), 160),
        description: `${words}\n\nNikto found this with test ${id}. It has no more to say about it, and doesn't rate it: check it by hand.`,
      };
    },
  };
}
