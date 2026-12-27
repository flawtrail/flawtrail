// Reports of scanners also have what a scanner logged in with, or guessed. A
// finding only has to say that it works, so the values stay out: a report is
// read by many people and kept for years. This finds what is written the usual
// way, not every secret there can be.

const GONE = "[left out]";
const NAMED = "(?:password|passwd|passphrase|passcode|pwd|secret|(?:client|shared)[_-]?secret|secret[_-]?(?:access[_-]?)?key|(?:access|account|api|encryption|private)[_-]?key|(?:access|refresh|id|auth|api|session|bearer)[_-]?token|cpassword)";
/** "Password: 90 days" and "password = none" are about a password, and say what is wrong with it. */
const ABOUT = "(?!\\[left|\\d{1,6} ?(?:day|month|year|hour|character|account|user|time|bit|of)|(?:true|false|null|undefined|none|empty|blank|not?|yes|never|required|optional|enabled|disabled|n/a)\\b)";

const FOUND: [RegExp, string | ((whole: string, ...groups: string[]) => string)][] = [
  [/-----BEGIN ([A-Z ]{0,30}PRIVATE KEY(?: BLOCK)?)-----[\s\S]*?(?:-----END \1-----|$)/g, "[private key left out]"],
  [/\b((?:proxy-)?authorization["']?: *["']?(?:(?:basic|bearer|digest|negotiate|ntlm|token|aws4-hmac-sha256) +)?)[^\s"'][^\r\n"']*/gi, `$1${GONE}`],
  // The names of cookies and their flags matter to a tester, the values don't.
  [/^(cookie: *)([^\r\n]+)/gim, (_, name = "", cookies = "") => name + cookies.replace(/=[^;]*/g, `=${GONE}`)],
  [/^(set-cookie: *[^=;\s]{1,200}=)[^;\r\n]*/gim, `$1${GONE}`],
  // password=x, "password": "x", <password>x</password>, PW 'x'
  [new RegExp(`(${NAMED}["']?[ \\t]{0,3}[:=][ \\t]{0,3})${ABOUT}(?:"[^"\\r\\n]{1,500}"|'[^'\\r\\n]{1,500}'|[^\\s"'&;,<>]{1,500})`, "gi"), `$1${GONE}`],
  [new RegExp(`(<(?:\\w{1,20}:)?${NAMED}>)[^<]{1,500}`, "gi"), `$1${GONE}`],
  [/\b((?:password|PW) )(?:"[^"\r\n]{1,200}"|'[^'\r\n]{1,200}')/gi, `$1${GONE}`],
  [/\b((?:u|user)?pass=)(?!\[left)[^\s"'&;,<>]{1,500}/gi, `$1${GONE}`],
  // A form that is sent in parts.
  [/(name="[^"\n]{0,60}(?:pass|pwd|secret|token)[^"\n]{0,60}"[^\n]{0,200}\n(?:[^\n]{1,200}\n){0,3}\n)[^\n]+/gi, `$1${GONE}`],
  // https://user:password@host
  [/(\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s/:@"'<>]{1,200}:)[^\s/@"'<>]{1,200}@/gi, `$1${GONE}@`],
  [/\b((?:AKIA|ASIA)[A-Z0-9]{4})[A-Z0-9]{12}\b/g, `$1${GONE}`],
  [/\b(?:gh[pousr]_|github_pat_|xox[abeprs]-|[rs]k_live_|AIza|glpat-)[\w-]{10,}/g, "[key left out]"],
  [/\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]*/g, "[token left out]"],
  // LM and NT hashes, as password dumps have them.
  [/\b[0-9a-f]{32}:[0-9a-f]{32}\b/gi, "[password hash left out]"],
];

/** The same text without passwords, keys and what keeps somebody signed in. */
export const withoutSecrets = (text: string): string => FOUND.reduce((t, [what, instead]) => t.replace(what, instead as string), text);

/** A table with tabs, as some scanners write it, without its columns of passwords and hashes. */
export function withoutSecretColumns(table: string): string {
  const [head = "", ...rows] = table.split("\n");
  const secret = head.split("\t").flatMap((name, i) => (/pass(?:word|wd|phrase)?\b|pwd|secret|hash|private.?key/i.test(name) ? [i] : []));
  if (!secret.length || !head.includes("\t")) return table;
  return [head, ...rows.map((row) => row.split("\t").map((cell, i) => (cell.trim() && secret.includes(i) ? GONE : cell)).join("\t"))].join("\n");
}
