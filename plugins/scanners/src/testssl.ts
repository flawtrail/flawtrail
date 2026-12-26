import { type About, cveLinks, type Importer, Issues, oneLine, type Severity, were, worst } from "./issues.ts";

// testssl.sh JSON: the flat list (--jsonfile) and the structured file
// (--jsonfile-pretty). It reports every single check, so one server easily has
// thirty lines that ask for the same change. Lines that are solved together
// become one finding: old versions, weak ciphers, and so on. Attacks with a
// fix of their own (Heartbleed, ROBOT …) stay apart.
//
// Format: "JSON and CSV results" in https://testssl.sh/doc/testssl.1.html. The
// ids are the first argument of fileout() in testssl.sh 3.0 to 3.3.

interface Row {
  id: string;
  severity: string;
  finding: string;
  cve: string;
  cwe: string;
  /** "www.example.com:443", or "" for problems before the first server. */
  server: string;
  address: string;
}

const PROBLEM = new Map<string, Severity>([["LOW", "low"], ["MEDIUM", "medium"], ["HIGH", "high"], ["CRITICAL", "critical"]]);
const GOOD = new Set(["OK", "INFO"]);
/** Checks that didn't run. They say nothing about the server. */
const FAILED = new Set(["WARN", "FATAL", "DEBUG"]);
/** The grade sums up the other lines, so it isn't a problem of its own. */
const SUMMARY = /^(?:overall_grade|final_score|grade_cap_|rating_|protocol_support_|key_exchange_score|cipher_strength_)/;

export const testssl: Importer = ({ text, includeInformational }) => {
  const issues = new Issues();
  const { rows, broken } = read(text, issues);

  /** One entry for every topic on every server. */
  const found = new Map<string, { topic: Topic; server: string; address: string; severity: Severity; lines: string[]; cves: string[] }>();
  const unchecked = new Map<string, Set<string>>();
  const problems = new Set<string>();
  let informational = 0;
  for (const r of rows) {
    if (FAILED.has(r.severity)) {
      // These two say it in words: the server didn't answer, or someone stopped the scan.
      if (r.server && r.id !== "scanProblem" && r.id !== "scanTime") unchecked.set(r.server, (unchecked.get(r.server) ?? new Set()).add(r.id));
      else problems.add(`${r.server || "testssl.sh"}: ${r.finding}`);
      continue;
    }
    const severity = SUMMARY.test(r.id) ? "info" : (PROBLEM.get(r.severity) ?? "info");
    if (severity === "info" && !includeInformational) {
      informational++;
      continue;
    }
    const topic = severity === "info" ? INFORMATION : topicOf(r);
    const key = JSON.stringify([topic.rule, r.server, r.address]);
    const f = found.get(key) ?? { topic, server: r.server, address: r.address, severity, lines: [], cves: [] };
    found.set(key, f);
    f.severity = worst(f.severity, severity);
    f.cves.push(r.cve);
    // Whole certificates are long and tell a reader nothing.
    if (!r.finding.startsWith("-----BEGIN")) f.lines.push(`${r.severity.padEnd(8)}  ${r.id}: ${oneLine(r.finding, 1000)}`);
  }

  for (const { topic, server, address, severity, lines, cves } of found.values()) {
    const { rule, ids: _, ...about } = topic;
    const caption = address && !server.startsWith(address) ? `${server} (${address})` : server;
    issues.add(rule, { severity, where: [server], evidence: [{ caption, text: lines.join("\n") }], references: severity === "info" ? [] : cveLinks(cves.join(" ")) }, () => about);
  }

  for (const p of [...problems].slice(0, 8)) issues.warn(p);
  for (const [server, checks] of [...unchecked].slice(0, 8)) issues.warn(`${server}: some checks didn't run, so this scan says nothing about ${[...checks].join(", ")}`);
  const quiet = Math.max(problems.size - 8, 0) + Math.max(unchecked.size - 8, 0);
  if (quiet) issues.warn(`Checks also failed in ${quiet} more places.`);
  if (broken) issues.warn(`${were(broken, "line")} skipped: the id or severity couldn't be read.`);
  if (informational) issues.warn(`${were(informational, "check")} left out: passed, or for information only.`);
  issues.skipped += broken + informational;
  return issues.result();
};

// ── Reading ──

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

function read(text: string, issues: Issues): { rows: Row[]; broken: number } {
  const rows: Row[] = [];
  let broken = 0;
  let known = false;
  const add = (v: unknown, server: string, address: string) => {
    const severity = isObject(v) ? str(v.severity).toUpperCase() : "";
    // "cert_notAfter <hostCert#2>" and "clientAuth_CA_list #3" are more of the same check.
    const id = isObject(v) ? oneLine(str(v.id).replace(/<[^<>]*>|#\d+/g, ""), 100) : "";
    if (!id || !(PROBLEM.has(severity) || GOOD.has(severity) || FAILED.has(severity))) return void broken++;
    known = true;
    const { finding, cve, cwe } = v as Json;
    rows.push({ id, severity, finding: str(finding), cve: str(cve), cwe: str(cwe), server: oneLine(server), address: oneLine(address, 100) });
  };

  const doc = parse(text, issues);
  for (const d of Array.isArray(doc) ? doc : [doc]) {
    if (!isObject(d) || !Array.isArray(d.scanResult)) {
      // Flat: every line names its server, as "www.example.com/192.0.2.10".
      const target = isObject(d) ? str(d.ip) : "";
      const slash = target.lastIndexOf("/");
      const name = slash < 0 ? target : target.slice(0, slash);
      add(d, name && `${name}:${str((d as Json).port)}`, target.slice(slash + 1));
      continue;
    }
    known = true;
    if (typeof d.scanTime === "string") issues.warn("The scan was stopped before it was done, so it isn't complete.");
    for (const [name, list] of Object.entries(d)) if (name.startsWith("clientProblem") && Array.isArray(list)) for (const v of list) add(v, "", "");
    for (const server of d.scanResult) {
      if (!isObject(server)) broken++;
      // A server that couldn't be reached is only a line that says so.
      else if (typeof server.id === "string") add(server, "", "");
      else for (const section of Object.values(server)) if (Array.isArray(section)) for (const v of section) add(v, `${str(server.targetHost)}:${str(server.port)}`, str(server.ip));
    }
  }
  if (!known && broken) throw new Error("This isn't a testssl.sh file. Run testssl.sh with --jsonfile scan.json and import scan.json.");
  if (!known) issues.warn("The file has no results. With --severity, testssl.sh only writes problems that are at least that severe.");
  return { rows, broken };
}

function parse(text: string, issues: Issues): unknown {
  try {
    return JSON.parse(text);
  } catch {
    try {
      // A scan that was stopped halfway leaves the list without its end.
      const list: unknown = JSON.parse(`${text.slice(0, text.lastIndexOf("}") + 1)}]`);
      issues.warn("The file stops halfway, so the scan isn't complete. What was there has been read.");
      return list;
    } catch {
      throw new Error("This isn't valid JSON. If the scan was stopped halfway, let it finish and import the new file.");
    }
  }
}

// ── Topics ──

interface Topic extends About {
  rule: string;
  /** The checks that belong to it. */
  ids: RegExp;
}

/** By id, so every id is only looked up once. */
const topics = new Map<string, Topic>();
function topicOf({ id, cwe }: Row): Topic {
  let topic = topics.get(id);
  if (!topic) {
    topic = TOPICS.find((t) => t.ids.test(id)) ?? {
      rule: id,
      ids: /^$/,
      title: `testssl.sh reports a problem with ${id.replace(/_/g, " ")}`,
      description: `testssl.sh calls this check ${id}. The evidence shows its answer for each server.`,
      cwe: oneLine(cwe, 20),
    };
    topics.set(id, topic);
  }
  return topic;
}

const INFORMATION: Topic = {
  rule: "information",
  ids: /^$/,
  title: "TLS settings",
  description: "Checks of testssl.sh that passed or only inform. They aren't problems.",
};

const UPDATE = "Update the TLS library or the product it is part of, and restart everything that uses it.";
const TOPICS: Topic[] = [
  {
    rule: "old-versions",
    ids: /^(?:SSLv2|SSLv3|TLS1|TLS1_1|DROWN|DROWN_hint|POODLE_SSL|fallback_SCSV)$/,
    title: "Old TLS versions are accepted",
    description: "The server accepts SSL 2, SSL 3, TLS 1.0 or TLS 1.1. These versions have known weaknesses (among them POODLE and DROWN) and are no longer allowed by current standards.",
    recommendation: "Allow only TLS 1.2 and TLS 1.3.",
    cwe: 327,
    references: ["https://datatracker.ietf.org/doc/html/rfc8996"],
  },
  {
    rule: "new-versions",
    ids: /^(?:TLS1_2|TLS1_3|QUIC|ALPN|ALPN_HTTP2|NPN)$/,
    title: "Current TLS versions are missing or don't work",
    description: "The server doesn't offer TLS 1.2 or TLS 1.3, or answers wrongly when it is asked for them. Clients then use an older version or can't connect.",
    recommendation: "Offer TLS 1.2 and TLS 1.3. That usually takes a newer version of the TLS library.",
    cwe: 327,
  },
  {
    rule: "post-quantum",
    ids: /^FS_KEMs$/,
    title: "Key exchange isn't prepared for quantum computers",
    description: "The server offers no key exchange that stays safe against quantum computers. Someone could record connections today and read them in the future. It matters for data that has to stay secret for many years.",
    recommendation: "Plan for X25519MLKEM768 in TLS 1.3 when the TLS library supports it.",
    cwe: 327,
  },
  {
    rule: "weak-ciphers",
    ids: /^(?:cipherlist_|cipher[-_]|cipherorder_|supportedciphers_|BEAST|LUCKY13$|SWEET32$|RC4$|FREAK$|LOGJAM|DH_groups$|P?FS)/,
    title: "Weak TLS ciphers are accepted",
    description:
      "The server accepts ways to encrypt a connection that are no longer safe, or prefers them. Known attacks use them: SWEET32 (3DES), LUCKY13 and BEAST (CBC), RC4, FREAK and LOGJAM (short keys from the export era). Without forward secrecy, recorded traffic can be read once the server's key leaks. Most of these attacks need a lot of traffic or a place on the network between client and server.",
    recommendation: "Offer only ciphers with forward secrecy (ECDHE) and AES-GCM or ChaCha20, and let the server choose the order. The Mozilla configuration generator has settings for common servers.",
    cwe: 327,
    references: ["https://ssl-config.mozilla.org/"],
  },
  {
    rule: "certificate-expiry",
    ids: /^(?:cert_expirationStatus|cert_notAfter|cert_validityPeriod|intermediate_cert_expiration|intermediate_cert_notAfter)$/,
    title: "TLS certificate has expired or expires soon",
    description: "Once a certificate has expired, people and programs that connect get an error, or learn to ignore it.",
    recommendation: "Install a new certificate, and renew it automatically from now on.",
    cwe: 298,
  },
  {
    rule: "certificate-trust",
    ids: /^(?:cert_trust|cert_chain_of_trust|cert_commonName|cert_commonName_wo_SNI|cert_subjectAltName|cert_keyUsage|cert_extKeyUsage|certs_list_ordering_problem|intermediate_cert_badOCSP)$/,
    title: "TLS certificate isn't trusted",
    description: "The certificate doesn't fit the name of the server, comes from an issuer that clients don't know, or its chain isn't complete. Whoever connects can't tell the server from an attacker who pretends to be it.",
    recommendation: "Use a certificate for the right names from an authority that the clients trust, and send the intermediate certificates along.",
    cwe: 295,
  },
  {
    rule: "certificate-strength",
    ids: /^(?:cert_signatureAlgorithm|cert_keySize|cert_serialNumberLen)$/,
    title: "TLS certificate has a weak key or signature",
    description: "The certificate has a short key, an outdated signature such as SHA-1, or a serial number that can be predicted.",
    recommendation: "Replace it with a certificate that is signed with SHA-256 and has an RSA key of 2048 bits or more, or an elliptic curve key of 256 bits.",
    cwe: 326,
  },
  {
    rule: "certificate-key-public",
    ids: /^pwnedkeys$/,
    title: "Private key of the TLS certificate is public",
    description: "The private key is in a public collection of leaked keys. Anyone can pretend to be this server.",
    recommendation: "Make a new key and certificate at once, revoke the old certificate, and find out how the key got out.",
    cwe: 321,
  },
  {
    rule: "certificate-safeguards",
    ids: /^(?:OCSP_stapling|cert_revocation|cert_mustStapleExtension|cert_crlDistributionPoints|cert_ocspURL|cert_eTLS|cert_extlifeSpan|cert_trust_wildcard|DNS_CAArecord|certificate_transparency)$/,
    title: "TLS certificate lacks extra safeguards",
    description: "The certificate works, but something that limits the damage of a stolen or wrongly issued certificate is missing: a CAA record in DNS, a way to revoke it, or a short lifetime. The evidence says which.",
    recommendation: "Add a CAA record that names your certificate authority, and use certificates with a short lifetime that are renewed automatically.",
    cwe: 295,
  },
  {
    rule: "hsts",
    ids: /^HSTS/,
    title: "HTTP Strict Transport Security is missing or too short",
    description: "Without the header Strict-Transport-Security a browser may open the site over plain HTTP first. An attacker on the network can use that moment to read or change the traffic.",
    recommendation: "Send Strict-Transport-Security with a max-age of at least six months. Add includeSubDomains once every subdomain works over HTTPS.",
    cwe: 319,
    references: ["https://datatracker.ietf.org/doc/html/rfc6797"],
  },
  {
    rule: "redirect",
    ids: /^insecure_redirect$/,
    title: "Site redirects to an address without TLS",
    description: "The HTTPS address sends visitors on to plain HTTP, where everything can be read and changed on the way.",
    recommendation: "Redirect to an https address only.",
    cwe: 319,
  },
  {
    rule: "headers",
    ids: /^(?:security_headers|HPKP|cookie_|banner_|ipv4_in_header|HTTP_header|X-|Content-Security-Policy|Access-Control-|Referrer-Policy|Permissions-Policy|Expect-CT)/,
    title: "HTTP response headers lack protection or give details away",
    description: "Headers that protect visitors are missing or wrong, or headers and cookies show details of the systems behind the site. The evidence says which.",
    recommendation: "Set Content-Security-Policy, X-Content-Type-Options and frame-ancestors, and remove internal addresses from headers and cookies.",
    cwe: 693,
  },
  {
    rule: "renegotiation",
    ids: /^(?:secure_renego|secure_client_renego|insecure_client_renego)$/,
    title: "TLS renegotiation is insecure",
    description: "A client can start the handshake again within a connection. In the old form an attacker can slip in their own data first; in the new form it can be used to keep the server busy.",
    recommendation: "Turn off renegotiation started by clients, and update servers that don't support secure renegotiation.",
    cwe: 310,
  },
  {
    rule: "standards",
    ids: /^(?:GREASE|pre_128cipher|TLS_misses_extension_23|TLS_extensions|TLS_timestamp)$/,
    title: "TLS software doesn't follow the standard",
    description: "The server reacts wrongly to something the standard allows. That isn't an attack in itself, but it breaks connections and usually means that the software is old.",
    recommendation: UPDATE,
  },
  {
    rule: "heartbleed",
    ids: /^heartbleed$/,
    title: "Heartbleed: memory of the server can be read",
    description: "Anyone who can connect can read pieces of the server's memory, with passwords, session cookies and the private key of the certificate. It leaves no trace.",
    recommendation: `${UPDATE} OpenSSL 1.0.1g fixed it. Then replace the certificate and its key, and passwords that went through the server.`,
    cwe: 125,
    references: ["https://heartbleed.com/"],
  },
  {
    rule: "ccs-injection",
    ids: /^CCS$/,
    title: "CCS injection: connections can be taken over",
    description: "OpenSSL accepts a certain message too early in the handshake. An attacker between client and server can make both use a weak key and read the connection.",
    recommendation: `${UPDATE} OpenSSL 0.9.8za, 1.0.0m and 1.0.1h fixed it.`,
    cwe: 310,
  },
  {
    rule: "ticketbleed",
    ids: /^ticketbleed$/,
    title: "Ticketbleed: memory of the server can be read",
    description: "F5 BIG-IP gives away up to 31 bytes of its memory at a time when a session is resumed.",
    recommendation: "Update BIG-IP. Until then, turn off session tickets in the client SSL profile.",
    cwe: 200,
  },
  {
    rule: "robot",
    ids: /^ROBOT$/,
    title: "ROBOT: the server decrypts for an attacker",
    description: "The server's answers show whether an RSA encrypted message was well formed. With many tries an attacker can decrypt recorded connections or sign in the server's name.",
    recommendation: "Turn off ciphers with RSA key exchange (names that start with TLS_RSA), and update the product.",
    cwe: 203,
    references: ["https://robotattack.org/"],
  },
  {
    rule: "crime",
    ids: /^CRIME_TLS$/,
    title: "CRIME: TLS compression is on",
    description: "TLS compression makes the length of a request depend on its contents. An attacker who can make a browser send requests can guess session cookies from that.",
    recommendation: "Turn off TLS compression.",
    cwe: 310,
  },
  {
    rule: "breach",
    ids: /^BREACH$/,
    title: "BREACH: compressed pages can leak secrets",
    description: "The site compresses its pages. When a page contains both a secret and something that an attacker can choose, the length of the answer gives the secret away bit by bit. testssl.sh only sees the compression, so check whether there are such pages.",
    recommendation: "Don't compress pages that contain secrets together with input from the request, or change such secrets (CSRF tokens) in every answer.",
    cwe: 310,
  },
  {
    rule: "poodle-tls",
    ids: /^POODLE_TLS$/,
    title: "POODLE: TLS padding isn't checked",
    description: "The server doesn't check the padding of encrypted messages. An attacker on the network can decrypt parts of them, such as session cookies.",
    recommendation: UPDATE,
    cwe: 310,
  },
  {
    rule: "winshock",
    ids: /^winshock$/,
    title: "Winshock: Windows TLS runs code of an attacker",
    description: "The TLS library of Windows (Schannel) lacks update MS14-066. An attacker can run code on the server without logging in.",
    recommendation: "Install the Windows updates.",
    cwe: 94,
  },
  {
    rule: "opossum",
    ids: /^opossum$/,
    title: "Opossum: HTTP and HTTPS answers can be mixed up",
    description: "The server can switch from plain HTTP to TLS within a connection (RFC 2817). An attacker on the network can use that to give a visitor the wrong answer.",
    recommendation: "Turn off the upgrade to TLS on port 80 (in Apache: SSLEngine optional).",
  },
  {
    rule: "starttls-injection",
    ids: /^starttls_injection$/,
    title: "Commands can be slipped in before STARTTLS",
    description: "The server keeps what it received before encryption started and treats it as part of the encrypted connection. An attacker on the network can put in commands, and in some cases steal logins or mail.",
    recommendation: "Update the mail server.",
    cwe: 74,
  },
];
