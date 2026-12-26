import { xmlAttr, xmlChildren, xmlText, type XmlNode } from "@flawtrail/plugin-kit";
import { type About, clean, cveLinks, type Importer, Issues, MAX_EVIDENCE, oneLine, place, plural, readXml, type Seen, type Severity, severityOf, webLinks } from "./issues.ts";

// Nmap XML (-oX). A port scan is mostly inventory, so an open port alone is
// not a finding. Three things are:
//
//   - a script that says something is vulnerable (NSE's vulns library), or one
//     of the well-known scripts below that shows a weakness in another way;
//   - services that are better kept away from others, as four low findings at
//     most, however large the scan is;
//   - with informational results on, one list of all open ports.
//
// Format: https://nmap.org/book/nmap-dtd.html and the @xmloutput of each script.

interface Script {
  id: string;
  output: string;
  node: XmlNode;
}
interface Port {
  /** "443/tcp" */
  number: string;
  /** The service's name without its number: vnc-1 and X11:1 are vnc and X11. */
  service: string;
  product: string;
  encrypted: boolean;
  /** As one line of a list. */
  line: string;
}

export const nmap: Importer = ({ text, includeInformational }, flawtrail) => {
  const run = readXml(flawtrail, text).nmaprun?.[0];
  if (!run) throw new Error("This isn't an Nmap file. Run nmap with -oX scan.xml and import scan.xml.");
  const issues = new Issues();
  const exposed = new Map<Exposure, { where: string[]; lines: string[] }>();
  const inventory: { where: string[]; lines: string[]; ports: number } = { where: [], lines: [], ports: 0 };

  for (const host of xmlChildren(run, "host")) {
    // Masscan writes the same format without a status, and only hosts that answered.
    const status = xmlChildren(host, "status")[0];
    if (status && xmlAttr(status, "state") !== "up") continue;
    const addresses = xmlChildren(host, "address");
    const address = xmlAttr(addresses.find((a) => xmlAttr(a, "addrtype") !== "mac") ?? addresses[0], "addr");
    if (!address) {
      issues.skipped++;
      continue;
    }
    const names = xmlChildren(xmlChildren(host, "hostnames")[0], "hostname");
    // The name that was scanned says more than what the address resolves back to.
    const name = xmlAttr(names.find((n) => xmlAttr(n, "type") === "user") ?? names[0], "name");
    const scanned = Number(xmlAttr(host, "endtime") || xmlAttr(run, "start"));

    for (const s of xmlChildren(xmlChildren(host, "hostscript")[0], "script")) readScript(issues, script(s), { where: place(address, "", name), scanned, product: "" });

    const open: string[] = [];
    for (const p of xmlChildren(xmlChildren(host, "ports")[0], "port")) {
      if (xmlAttr(xmlChildren(p, "state")[0], "state") !== "open") continue;
      const port = readPort(p);
      const where = place(address, port.number, name);
      open.push(port.line);
      for (const s of xmlChildren(p, "script")) readScript(issues, script(s), { where, scanned, product: port.product });

      const exposure = exposureOf(port);
      if (exposure) {
        const e = exposed.get(exposure) ?? { where: [], lines: [] };
        exposed.set(exposure, e);
        e.where.push(where);
        e.lines.push(`${place(address, "", name)}  ${port.line}`);
      }
    }
    if (open.length) {
      inventory.where.push(place(address, "", name));
      inventory.lines.push([place(address, "", name), ...open.map((l) => `  ${l}`)].join("\n"));
      inventory.ports += open.length;
    }
  }

  for (const [{ rule, ...about }, { where, lines }] of exposed) issues.add(rule, { severity: "low", where, evidence: pages("Open ports", lines, "\n") }, () => about);

  const size = `${plural(inventory.ports, "open port")} on ${plural(inventory.where.length, "host")}`;
  if (includeInformational && inventory.ports)
    issues.add("open-ports", { severity: "info", where: inventory.where, evidence: pages("Open ports", inventory.lines, "\n\n") }, () => ({
      title: "Open ports",
      description: `Nmap found ${size}. This is a list of what can be reached, not a problem by itself.`,
      recommendation: "Compare the list with what should be reachable, and close the rest.",
    }));
  else if (inventory.ports) {
    issues.skipped++;
    issues.warn(`The list of ${size} was left out. Include informational issues to import it.`);
  } else issues.warn("The scan found no open ports.");

  if (xmlAttr(xmlChildren(xmlChildren(run, "runstats")[0], "finished")[0], "exit") === "error") issues.warn("Nmap ended with an error, so part of the scan may be missing.");
  return issues.result();
};

function readPort(p: XmlNode): Port {
  const number = `${xmlAttr(p, "portid")}/${xmlAttr(p, "protocol") || "tcp"}`;
  const service = xmlChildren(p, "service")[0];
  const name = xmlAttr(service, "name");
  const product = oneLine(xmlAttr(service, "product"), 100);
  const encrypted = xmlAttr(service, "tunnel") === "ssl";
  const details = [product, xmlAttr(service, "version"), xmlAttr(service, "extrainfo") && `(${xmlAttr(service, "extrainfo")})`].filter(Boolean).join(" ");
  // Without -sV the name is only what usually runs on that port.
  const guessed = xmlAttr(service, "method") === "table" ? "(guessed from the port number)" : "";
  return {
    number,
    service: name.replace(/[-:]\d+$/, ""),
    product,
    encrypted,
    line: `${number.padEnd(9)}  ${oneLine([name || "unknown", encrypted && "over TLS", details, guessed].filter(Boolean).join(" "), 400)}`,
  };
}

/** A long list as evidence, in pieces that fit. */
function pages(caption: string, entries: string[], between: string): { caption: string; text: string }[] {
  const out: string[] = [];
  let left = 0;
  for (const e of entries) {
    if (out.length && out.at(-1)!.length + e.length < 50_000) out[out.length - 1] += between + e;
    else if (out.length < MAX_EVIDENCE) out.push(e);
    else left++;
  }
  if (left) out[out.length - 1] += `${between}… ${left} more were left out.`;
  return out.map((text, i) => ({ caption: out.length > 1 ? `${caption} (${i + 1} of ${out.length})` : caption, text }));
}

// ── Scripts ──

const script = (node: XmlNode): Script => ({ id: xmlAttr(node, "id"), output: xmlAttr(node, "output"), node });
const tables = (node: XmlNode | undefined) => xmlChildren(node, "table");
const table = (node: XmlNode | undefined, key: string) => tables(node).find((t) => xmlAttr(t, "key") === key);
const elems = (node: XmlNode | undefined) => xmlChildren(node, "elem").map((e) => xmlText(e).trim());
const elem = (node: XmlNode | undefined, key: string) => xmlText(xmlChildren(node, "elem").find((e) => xmlAttr(e, "key") === key)).trim();

interface At {
  where: string;
  /** When it was scanned, in seconds. */
  scanned: number;
  product: string;
}

function readScript(issues: Issues, s: Script, at: At) {
  const seen = (severity: Severity): Seen => ({ severity, where: [at.where], evidence: [{ caption: `${s.id} on ${at.where}`, text: s.output }] });
  const reported = tables(s.node).filter((t) => elem(t, "title") && elem(t, "state"));
  for (const t of reported) {
    // Also "LIKELY VULNERABLE", "VULNERABLE (Exploitable)" and "VULNERABLE (DoS)", but not "NOT VULNERABLE".
    if (/^(LIKELY )?VULNERABLE/.test(elem(t, "state"))) issues.add(vulnerabilityRule(s, t), seen(vulnerabilitySeverity(s, t)), () => vulnerability(s, t));
  }
  if (reported.length) return;
  if (s.id === "vulners") return readVulners(issues, s, at, seen);
  for (const [weakness, severity] of CHECKS.get(s.id)?.(s, at) ?? []) issues.add(weakness, seen(severity), () => WEAKNESSES[weakness]);
}

// The structured output of NSE's vulns library: a table for every
// vulnerability, under its CVE or a number that Nmap makes up.

function vulnerabilityRule(s: Script, t: XmlNode): string {
  const key = xmlAttr(t, "key");
  return `${s.id}:${/^CVE-\d/i.test(key) ? key.toUpperCase() : oneLine(elem(t, "title"), 120).toLowerCase()}`;
}

function vulnerabilitySeverity(s: Script, t: XmlNode): Severity {
  const scores = xmlChildren(table(t, "scores"), "elem").map((e) => parseFloat(xmlText(e))).filter((n) => n > 0);
  if (scores.length) return severityOf(Math.max(...scores));
  // The risk factor is only in the text, a few lines after the title.
  const from = s.output.indexOf(elem(t, "title"));
  const [, own = ""] = s.output.slice(Math.max(from, 0)).split("State:", 2);
  const risk = /Risk factor: *(high|medium|low)/i.exec(own)?.[1]?.toLowerCase();
  return risk ? (risk as Severity) : "medium";
}

function vulnerability(s: Script, t: XmlNode): About {
  const title = elem(t, "title");
  // Some scripts put their whole explanation in the title.
  const short = title.length > 120 ? title.split(". ", 1)[0]! : title;
  // Written as one block of text or as lines.
  const words = elem(t, "description") || elems(table(t, "description")).join("\n");
  const links = elems(table(t, "refs"));
  return {
    title: short,
    description: clean([short !== title && title, words, elem(t, "state").startsWith("LIKELY") && "Nmap calls this likely, not certain. Check it by hand.", `Found by the Nmap script ${s.id}.`].filter(Boolean).join("\n\n"), 10_000),
    recommendation: "Install the supplier's update or follow their advice for this vulnerability, then run the script again.",
    // cve.mitre.org has moved to cve.org, so those links are made anew.
    references: [...cveLinks([xmlAttr(t, "key"), ...elems(table(t, "ids")), ...links].join(" ")), ...webLinks(links.filter((l) => !l.includes("//cve.mitre.org/")))],
  };
}

/** The vulners script looks a version up in a list of CVEs. One finding per product, not one per CVE. */
function readVulners(issues: Issues, s: Script, at: At, seen: (severity: Severity) => Seen) {
  for (const t of tables(s.node)) {
    const known = tables(t).map((v) => ({ id: elem(v, "id"), score: Number(elem(v, "cvss")) || 0 })).sort((a, b) => b.score - a.score);
    if (!known.length) continue;
    // cpe:/a:vendor:product:version
    const product = at.product || oneLine(xmlAttr(t, "key").split(":")[3] ?? "", 100).replace(/_/g, " ") || "A service";
    const references = cveLinks(known.slice(0, 20).map((v) => v.id).join(" "));
    issues.add(`vulners:${product.toLowerCase()}`, { ...seen(severityOf(known[0]!.score)), references }, () => ({
      title: `${product} has known vulnerabilities`,
      description: `The version that ${product} reports is on public lists of vulnerabilities. Nothing was tested: the Nmap script vulners only compares version numbers, and many distributions fix problems without changing the version.`,
      recommendation: "Check the installed package against the supplier's advisories, and update it.",
      cwe: 1395,
    }));
  }
}

const RISKY_METHODS = new Set(["PUT", "DELETE", "TRACE", "CONNECT"]);
const OLD_TLS = new Set(["SSLv3", "TLSv1.0", "TLSv1.1"]);

/** Well-known scripts that show a weakness without the vulns library. */
const CHECKS = new Map<string, (s: Script, at: At) => [Weakness, Severity][]>([
  ["ftp-anon", (s) => (s.output.includes("Anonymous FTP login allowed") ? [["ftp-anonymous", "medium"]] : [])],
  ["http-default-accounts", (s) => (tables(s.node).some((t) => table(t, "credentials")) ? [["default-password", "high"]] : [])],
  ["http-git", (s) => (s.output.includes("Git repository found") ? [["http-git", "medium"]] : [])],
  ["http-methods", (s) => (tables(s.node).some((t) => elems(t).some((m) => RISKY_METHODS.has(m))) ? [["http-methods", "low"]] : [])],
  ["mongodb-databases", (s) => (s.output.includes("sizeOnDisk") ? [["mongodb-open", "high"]] : [])],
  ["mysql-empty-password", (s) => (s.output.includes("has empty password") ? [["mysql-empty-password", "high"]] : [])],
  ["redis-info", (s) => (elem(s.node, "Version") ? [["redis-open", "high"]] : [])],
  ["smb-protocols", (s) => (elems(table(s.node, "dialects")).some((d) => d.includes("SMBv1")) ? [["smb-v1", "medium"]] : [])],
  ["smb-security-mode", (s) => (["disabled", "supported"].includes(elem(s.node, "message_signing")) ? [["smb-signing", "medium"]] : [])],
  ["smb2-security-mode", (s) => (tables(s.node).some((t) => elems(t).some((m) => /not required|disabled/.test(m))) ? [["smb-signing", "medium"]] : [])],
  ["snmp-brute", (s) => (s.output.includes("Valid credentials") ? [["snmp-community", "high"]] : [])],
  ["ssl-cert", certificate],
  ["ssl-enum-ciphers", ciphers],
  ["sslv2", (s) => (elems(s.node).includes("SSLv2 supported") ? [["tls-old", "high"]] : [])],
  ["vnc-info", (s) => (elem(s.node, "WARNING").includes("does not require authentication") ? [["vnc-open", "high"]] : [])],
  ["x11-access", (s) => (s.output.includes("access is granted") ? [["x11-open", "high"]] : [])],
]);

function certificate({ node }: Script, { scanned }: At): [Weakness, Severity][] {
  const out: [Weakness, Severity][] = [];
  // Compared with the moment of the scan, so the same file always gives the same answer.
  const until = Date.parse(`${elem(table(node, "validity"), "notAfter")}Z`);
  if (scanned && until < scanned * 1000) out.push(["certificate-expired", "medium"]);
  const key = table(node, "pubkey");
  const bits = Number(elem(key, "bits"));
  if (/md[245]|sha1/i.test(elem(node, "sig_algo")) || (bits > 0 && bits < (elem(key, "type") === "ec" ? 224 : 2048))) out.push(["certificate-weak", "medium"]);
  const [subject, issuer] = ["subject", "issuer"].map((k) => JSON.stringify(xmlChildren(table(node, k), "elem")));
  if (subject !== "[]" && subject === issuer) out.push(["certificate-self-signed", "low"]);
  return out;
}

function ciphers({ node }: Script): [Weakness, Severity][] {
  const out: [Weakness, Severity][] = [];
  const old = tables(node).map((t) => xmlAttr(t, "key")).filter((v) => OLD_TLS.has(v));
  if (old.length) out.push(["tls-old", old.includes("SSLv3") ? "high" : "low"]);
  // The script's own grade, A to F. B is still fine.
  const grade = elem(node, "least strength");
  if (/^[C-F]$/.test(grade)) out.push(["tls-weak", grade === "F" ? "high" : "medium"]);
  return out;
}

type Weakness = keyof typeof WEAKNESSES;
const WEAKNESSES = {
  "certificate-expired": {
    title: "TLS certificate has expired",
    description: "The certificate was no longer valid when it was scanned. People and programs that connect get an error, or learn to ignore it.",
    recommendation: "Install a new certificate, and renew it automatically from now on.",
    cwe: 298,
  },
  "certificate-self-signed": {
    title: "TLS certificate is self-signed",
    description: "The certificate was issued by the server itself. Whoever connects can't tell it from a certificate that an attacker made.",
    recommendation: "Use a certificate from an authority that the clients trust. An internal one is enough for internal services.",
    cwe: 295,
  },
  "certificate-weak": {
    title: "TLS certificate has a weak key or signature",
    description: "The certificate is signed with MD5 or SHA-1, or its key is shorter than is considered safe (2048 bits for RSA).",
    recommendation: "Replace it with a certificate that is signed with SHA-256 and has an RSA key of 2048 bits or more, or an elliptic curve key of 256 bits.",
    cwe: 326,
  },
  "default-password": {
    title: "Default password still works",
    description: "Nmap logged in to a web interface with the user name and password it is delivered with. They are in its manual, so anyone can do the same.",
    recommendation: "Change the password, and only let administrators reach the interface.",
    cwe: 1392,
  },
  "ftp-anonymous": {
    title: "FTP allows anonymous login",
    description: "Anyone can log in to the FTP server without an account. The evidence shows what is there. Folders marked “writeable” also accept files from anyone.",
    recommendation: "Turn anonymous login off, or make sure that only public files are there and nothing can be uploaded.",
    cwe: 284,
  },
  "http-git": {
    title: "Git repository can be downloaded from the web server",
    description: "The folder .git is served to everyone. With it the source code and its history can be put together again, with any passwords that were ever committed.",
    recommendation: "Remove .git from the web server or block access to it. Replace secrets that were in the repository.",
    cwe: 527,
  },
  "http-methods": {
    title: "Web server allows risky HTTP methods",
    description: "The server says that it accepts PUT, DELETE, TRACE or CONNECT. An API may need some of them; a web site usually doesn't.",
    recommendation: "Turn off the methods that nothing uses, and check that the others need a login.",
    cwe: 650,
  },
  "mongodb-open": {
    title: "MongoDB can be used without a password",
    description: "MongoDB listed its databases without asking for a login. Whoever reaches it can read them, and usually change them too.",
    recommendation: "Turn on access control (security.authorization), and only let the servers that need the database reach it.",
    cwe: 306,
  },
  "mysql-empty-password": {
    title: "MySQL account has no password",
    description: "At least one account can log in to the database without a password.",
    recommendation: "Set a password or remove the account, and only let the servers that need the database reach it.",
    cwe: 521,
  },
  "redis-open": {
    title: "Redis can be used without a password",
    description: "Redis answered without asking for a login. Whoever reaches it can read and change everything in it, and often take over the server.",
    recommendation: "Let Redis listen only where it is needed, and turn on authentication (ACLs or requirepass).",
    cwe: 306,
  },
  "smb-signing": {
    title: "SMB signing isn't required",
    description: "The server accepts SMB connections that aren't signed. An attacker on the network can pass on someone else's login to it (NTLM relay) and act with their rights.",
    recommendation: "Require SMB signing on servers and clients, with group policy where possible.",
    cwe: 347,
    references: ["https://learn.microsoft.com/en-us/troubleshoot/windows-server/networking/overview-server-message-block-signing"],
  },
  "smb-v1": {
    title: "SMB version 1 is enabled",
    description: "SMBv1 is outdated, has no protection against tampering and was the way in for WannaCry and NotPetya.",
    recommendation: "Turn SMBv1 off. Replace or isolate devices that can't do without it.",
    references: ["https://learn.microsoft.com/en-us/windows-server/storage/file-server/troubleshoot/detect-enable-and-disable-smbv1-v2-v3"],
  },
  "snmp-community": {
    title: "SNMP accepts a community name that is easy to guess",
    description: "The SNMP service answers to a community name from a list of common ones. It can give away configuration, users and network layout, and with write access let an attacker change them.",
    recommendation: "Use SNMPv3 with authentication and encryption, or turn SNMP off. Until then, change the community name and only let the monitoring servers reach it.",
    cwe: 1392,
  },
  "tls-old": {
    title: "Old TLS versions are accepted",
    description: "The server accepts SSL 2, SSL 3, TLS 1.0 or TLS 1.1. These versions have known weaknesses and are no longer allowed by current standards.",
    recommendation: "Allow only TLS 1.2 and TLS 1.3.",
    cwe: 327,
    references: ["https://datatracker.ietf.org/doc/html/rfc8996"],
  },
  "tls-weak": {
    title: "Weak TLS ciphers or keys are accepted",
    description: "Nmap graded at least one way to encrypt a connection as weak (C to F), for example with 3DES, RC4 or a short key. The warnings in the evidence say why.",
    recommendation: "Offer only ciphers with forward secrecy and AES-GCM or ChaCha20, and leave the rest out.",
    cwe: 327,
    references: ["https://ssl-config.mozilla.org/"],
  },
  "vnc-open": {
    title: "VNC can be used without a password",
    description: "The VNC server doesn't ask for a password. Whoever reaches it sees the screen and controls mouse and keyboard.",
    recommendation: "Set a password, and only allow VNC through a VPN or SSH tunnel.",
    cwe: 306,
  },
  "x11-open": {
    title: "X11 display is open to everyone",
    description: "The X server accepts connections from anyone. An attacker can watch the screen, read what is typed and type along.",
    recommendation: "Turn off access over the network (-nolisten tcp) and use SSH forwarding instead.",
    cwe: 306,
  },
} satisfies Record<string, About>;

// ── Services that are better kept away from others ──

interface Exposure extends About {
  rule: string;
  services: string[];
}
const EXPOSURES: Exposure[] = [
  {
    rule: "exposed-cleartext",
    services: ["telnet", "ftp", "tftp", "login", "shell", "exec"],
    title: "Services without encryption can be reached",
    description: "Telnet, FTP and the old r-commands send everything as readable text, passwords included. Whoever can listen on the network can read them.",
    recommendation: "Replace them with SSH, SFTP or HTTPS, and turn the old ones off.",
    cwe: 319,
  },
  {
    rule: "exposed-databases",
    services: ["mysql", "postgresql", "ms-sql-s", "oracle", "oracle-tns", "mongod", "mongodb", "redis", "memcache", "memcached", "couchdb", "cassandra", "elasticsearch", "ibm-db2", "etcd-client"],
    title: "Databases can be reached",
    description: "Databases answered from where the scan ran. Usually only the applications that use them need that, and every other way in is one more to guard.",
    recommendation: "Only let the servers that use a database connect to it.",
    cwe: 668,
  },
  {
    rule: "exposed-remote-control",
    services: ["ms-wbt-server", "vnc", "vnc-http", "X11", "wsman", "wsmans", "docker", "jdwp", "adb", "snmp", "asf-rmcp"],
    title: "Remote control services can be reached",
    description: "Services that control or manage a machine answered from where the scan ran: remote desktops, WinRM, Docker, SNMP, IPMI or debuggers. They are a favourite target for guessed passwords and new vulnerabilities.",
    recommendation: "Put them behind a VPN or a management network, and require more than a password.",
    cwe: 668,
  },
  {
    rule: "exposed-files",
    services: ["microsoft-ds", "netbios-ssn", "nfs", "rsync", "afp", "iscsi"],
    title: "File sharing can be reached",
    description: "File services (SMB, NFS, rsync, AFP or iSCSI) answered from where the scan ran. From the internet that is a serious risk; inside a network it depends on who can reach them.",
    recommendation: "Block them at the edge of the network, and inside it only allow the machines that share files.",
    cwe: 668,
  },
];
const BY_SERVICE = new Map(EXPOSURES.flatMap((e) => e.services.map((s) => [s, e] as const)));

function exposureOf({ service, product, encrypted }: Port): Exposure | undefined {
  // Databases that speak HTTP are only known by their product.
  const exposure = BY_SERVICE.get(/^(elasticsearch|couchdb)/i.exec(product)?.[1]?.toLowerCase() ?? service);
  return encrypted && exposure?.rule === "exposed-cleartext" ? undefined : exposure;
}
