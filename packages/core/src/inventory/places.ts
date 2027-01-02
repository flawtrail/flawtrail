import { parseIp, parseNetwork } from "./address";
import { domainKey } from "./names";

// Where something is, as people write it: https://portal.aster.example/login, 10.42.16.24:8443 or
// "portal-01.aster.internal (10.42.16.24)". Only addresses and names are read, never what a sentence says.

export interface Place {
  kind: "ip" | "domain" | "network";
  /** As the inventory writes it. */
  key: string;
  /** Said, or known from how the address starts. */
  port: number | null;
}

const PORTS: Record<string, number> = { http: 80, ws: 80, https: 443, wss: 443, ftp: 21, ssh: 22, sftp: 22, smb: 445, rdp: 3389, ldap: 389, ldaps: 636 };

/** How words end that aren't names of anything: files, and e.g. */
const FILE = /\.(?:[a-z0-9]|html?|php\d?|aspx?|jspx?|js|mjs|ts|css|json|ya?ml|xml|txt|md|csv|pdf|docx?|xlsx?|png|jpe?g|gif|svg|zip|gz|tar|py|rb|go|rs|sh|ps1|exe|dll|jar|war|conf|cfg|ini|log|sql|bak|key|pem|crt)$/;

function placeIn(word: string): Place | null {
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(word)?.[1]?.toLowerCase() ?? "";
  const rest = word.slice(scheme ? scheme.length + 3 : 0);
  if (!scheme) {
    const net = /\/\d{1,3}$/.test(rest) ? parseNetwork(rest) : null;
    if (net) return { kind: "network", key: net.text, port: null };
    // An IPv6 address has the colons itself.
    const ip = parseIp(rest);
    if (ip) return { kind: "ip", key: ip.text, port: null };
  }
  const at = rest.replace(/[/?#].*$/, "").replace(/^[^@]*@/, "");
  const [, inBrackets, name, said] = /^(?:\[([^\]]+)\]|([^:]+))(?::(\d{1,5}))?$/.exec(at) ?? [];
  const host = inBrackets ?? name;
  if (!host) return null;
  const port = said ? Number(said) : (PORTS[scheme] ?? null);
  if (port !== null && (port < 1 || port > 65_535)) return null;
  const ip = parseIp(host);
  if (ip) return { kind: "ip", key: ip.text, port };
  const domain = domainKey(host);
  // login.php is a file, unless somebody wrote https:// before it.
  return domain?.includes(".") && (scheme || said || !FILE.test(domain)) ? { kind: "domain", key: domain, port } : null;
}

/** Without the dots and colons that end a sentence. */
function withoutEnd(word: string): string {
  let end = word.length;
  while (end && ".:".includes(word[end - 1]!)) end--;
  return word.slice(0, end);
}

/** The places in one line, each once. */
export function placesIn(line: string): Place[] {
  const found = line.split(/[\s,;()<>"'|]+/).flatMap((w) => placeIn(withoutEnd(w)) ?? []);
  return found.filter((p, i) => found.findIndex((x) => x.key === p.key && x.port === p.port) === i);
}
