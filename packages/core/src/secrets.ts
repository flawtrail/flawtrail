// Passwords and tokens in a command or in what it answered. They end up in a log
// that a whole team reads and that goes into backups, so whoever writes one hears
// about it and can take them out. It only finds what looks like one: nothing is
// changed on its own, and that nothing was found is no promise.

export interface FoundSecrets {
  /** The text with "…" where each one was. */
  text: string;
  /** What was found, in words, each once: "a password", "a cookie". */
  found: string[];
}

interface Pattern {
  what: string;
  /** Its last group is the secret. What stands before it stays. */
  re: RegExp;
  /** Whether the whole text is one where this means something. */
  when?: RegExp;
}

/** Already taken out, or where one goes: …, ***, $TOKEN, {token}, <token>, FUZZ, ^PASS^, REDACTED, [removed]. */
const NOTHING = /^(?:…|\.{3}|\*+|x{3,}|\$.*|%\w+%|\{.*|<.*|\^\w+\^|FUZZ\w*|\[?(?:redacted|removed)\]?|true|false|null|none|undefined|required|optional|yes|no|on|off)$/i;

// Tools where -p takes a password. For most others it is a port.
const LOGS_IN = /(?:^|[\s/\\|;&(])(?:nxc|netexec|crackmapexec|cme|evil-winrm|smbmap|sshpass|mysql|mysqldump|mongo|mongosh|certipy(?:-ad)?|bloodhound(?:-python|\.py)?|bloodyad|kerbrute|wfuzz|medusa|ncrack|hydra|xfreerdp|wmiexec|psql)(?:\.py|\.exe)?(?=\s)/i;

const NAMES = "(?:pg|ssh)?pass(?:word|wd|phrase)?|pwd|secret|client[_-]?secret|api[_-]?key|access[_-]?key(?:[_-]?id)?|secret[_-]?(?:access[_-]?)?key|private[_-]?key|(?:access|refresh|id|auth|bearer|session|csrf|api)[_-]?token|token|session(?:[_-]?id)?|jsessionid|phpsessid|passord";
const VALUE = String.raw`[^\s"'&;,<>\\]{3,400}`;

const PATTERNS: Pattern[] = [
  { what: "a private key", re: /(-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----)([\s\S]{1,8000}?)(?=-----END|$)/g },
  { what: "an Authorization header", re: /(\b(?:proxy-)?authorization\s{0,5}[:=]\s{0,5}["']?(?:(?:bearer|basic|digest|negotiate|ntlm|token|apikey)\s{1,5})?)([^\s"'\r\n][^"'\r\n]{2,4000})/gi },
  // The name and flags of a cookie that is set can be the finding.
  { what: "a cookie", re: /(\bset-cookie\s{0,5}:\s{0,5}[^=\s;"']{1,100}=)([^;"'\r\n]{3,4000})/gi },
  { what: "a cookie", re: /((?<!set-)\bcookie\s{0,5}:\s{0,5}[^=\s;"']{1,100}=)([^"'\r\n]{3,4000})/gi },
  { what: "a cookie", re: /((?:^|\s)(?:-b|--cookie)(?:=|\s{1,5})["'][^=\s;"']{1,100}=)([^"'\r\n]{3,4000})/g },
  { what: "a cookie", re: /((?:^|\s)(?:-b|--cookie)(?:=|\s{1,5})[^=\s;"']{1,100}=)([^"'\s]{3,4000})/g },
  { what: "a key", re: /(\b(?:x-)?(?:api-key|auth-token|access-token|csrf-token|xsrf-token|amz-security-token)\s{0,5}:\s{0,5})([^\s"'\r\n]{3,1000})/gi },
  { what: "a password", re: /(\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s/:@"']{1,100}:)([^\s/@"']{1,200})(?=@)/gi },
  { what: "a token", re: /(\b)(eyJ[\w-]{5,2000}\.[\w-]{5,4000}(?:\.[\w-]{0,2000})?)/g },
  { what: "a key", re: /(\b)((?:AKIA|ASIA)[0-9A-Z]{16}|gh[pousr]_\w{20,255}|github_pat_\w{20,255}|glpat-[\w-]{20,100}|xox[abeoprs]-[\w-]{10,250}|AIza[\w-]{35}|sk[-_](?:live_|test_)?[\w-]{20,200}|(?:mca|mcr|mcc)_[\w-]{20,100}|npm_\w{30,60})/g },
  { what: "a password hash", re: /(\b)([0-9a-f]{32}:[0-9a-f]{32})(?![0-9a-f])/gi },
  { what: "a password hash", re: /(\$(?:krb5(?:tgs|asrep|pa)|2[aby]|6|5|1|y|argon2\w{0,2}|NT)\$)([\w$*./@+=:,-]{8,8000})/g },
  { what: "a password hash", re: /((?:^|\s)-H\s{0,5}["']?)(:?[0-9a-f]{32})(?![0-9a-f])/gi },
  // In quotes one can have spaces: --password "…", password="…". A sentence in JSON is no password.
  ...['"', "'"].flatMap((q): Pattern[] => [
    { what: "a password", re: new RegExp(String.raw`((?:^|\s)--?(?:[\w-]{1,30}-)?(?:pass(?:word|wd|phrase)?|pwd|secret|token|hashes)(?:=|\s{1,5})${q})([^${q}\r\n]{3,400})(?=${q})`, "gi") },
    { what: "a password", re: new RegExp(String.raw`((?:^|[^\w-]|_)(?:${NAMES})=${q})([^${q}\r\n]{3,400})(?=${q})`, "gi") },
  ]),
  // --password=…, --token …, /p:…
  { what: "a password", re: new RegExp(String.raw`((?:^|\s)--?(?:[\w-]{1,30}-)?(?:pass(?:word|wd|phrase)?|pwd|secret|token|api-?key|hashes)(?:=|\s{1,5})["']?)(${VALUE})`, "gi") },
  { what: "a password", re: /((?:^|\s)\/p(?:ass(?:word)?)?:["']?)([^\s"']{1,200})/gi },
  // curl -u name:…
  { what: "a password", re: /((?:^|\s)(?:-u|--user|--proxy-user)(?:=|\s{0,5})["']?[^\s:"']{1,100}:)(?!\/\/)([^\s"']{1,200})/g },
  { what: "a password", re: /((?:^|\s)-p\s{0,5}["']?)([^\s"']{3,200})/g, when: LOGS_IN },
  // Impacket: domain/name:…@host
  { what: "a password", re: /((?:^|\s)["']?[\w.-]{1,100}\/[\w.$-]{1,100}:)([^\s@"']{1,200})(?=@)/g },
  // password=…, "token": "…", also as \"token\": \"…\" inside other quotes
  { what: "a password", re: new RegExp(String.raw`((?:^|[^\w-]|_)(?:${NAMES})(?:\\?["'])?[ \t]{0,3}(?:=|:)[ \t]{0,3}(?:\\?["'])?)(${VALUE})`, "gi") },
];

const TOKEN_NAMES = /token|session|sessid|key|csrf/i;
const SCHEME = /^(?:bearer|basic|digest|negotiate|ntlm|token|apikey)\s+/i;

/** The text without what looks like a password, a token or a key, and what that was. */
export function withoutSecrets(raw: string): FoundSecrets {
  const found = new Set<string>();
  let text = raw;
  for (const { what, re, when } of PATTERNS) {
    if (when && !when.test(raw)) continue;
    text = text.replace(re, (all: string, before: string, secret: string) => {
      const bare = secret.trim().replace(SCHEME, "");
      if (NOTHING.test(bare) || bare.startsWith("…")) return all;
      // Ports after -p, for a tool that takes both.
      if (when && /^[\d,-]+$/.test(bare)) return all;
      found.add(what === "a password" && TOKEN_NAMES.test(before) ? (/key/i.test(before) ? "a key" : "a token") : what);
      return `${before}…${what === "a private key" ? "\n" : ""}`;
    });
  }
  return { text: found.size ? text : raw, found: [...found] };
}
