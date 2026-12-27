import { find, nameOf, parentOf, TACTICS } from "./list.ts";
import type { Mark } from "./marks.ts";

// Techniques that may fit a finding, from its CWE and its words. MITRE has no
// official list from CWE to ATT&CK, so these are rules of thumb, and a person
// decides about each of them.

const WEB = "T1190";
/** From weaknesses to what an attacker does with them. */
const BY_CWE: [cwes: number[], techniques: string[]][] = [
  [[89, 564, 943], [WEB, "T1213"]],
  [[79, 80, 87], ["T1059.007", "T1539"]],
  [[77, 78, 88], [WEB, "T1059"]],
  [[94, 95, 96, 917, 1336], [WEB, "T1059"]],
  [[434], [WEB, "T1505.003"]],
  [[22, 23, 36, 73, 98], [WEB, "T1005"]],
  [[611, 776], [WEB, "T1005"]],
  [[918], [WEB, "T1552.005"]],
  [[502, 1321, 444], [WEB]],
  [[284, 285, 639, 862, 863, 566, 425], [WEB, "T1213"]],
  [[287, 288, 290, 294, 302, 303, 304, 305, 306, 1390], [WEB, "T1078"]],
  [[307, 837], ["T1110.003", "T1110.004", "T1110.001"]],
  [[521], ["T1110.001", "T1110.003"]],
  [[308], ["T1078", "T1110.004"]],
  [[1391, 1392, 1393, 798], ["T1078.001"]],
  [[259, 798, 256, 257, 260, 312, 313, 522, 526, 540, 547], ["T1552.001"]],
  [[321, 1394], ["T1552.004", "T1606"]],
  [[319, 311, 523], ["T1040", "T1557"]],
  [[295, 297, 300], ["T1557"]],
  [[326, 327], ["T1557", "T1040"]],
  [[328, 759, 760, 916], ["T1110.002"]],
  [[330, 331, 338, 340, 345, 347, 565], ["T1606"]],
  [[352], ["T1204.001", "T1185"]],
  [[384, 613], ["T1550.004"]],
  [[614, 1004, 539], ["T1539"]],
  [[601], ["T1566.002", "T1204.001"]],
  [[451, 1021], ["T1204.001"]],
  [[203, 204], ["T1589.002"]],
  [[209, 497, 550], ["T1592.002"]],
  [[200, 538, 548, 552], ["T1594"]],
  [[250, 266, 269, 272, 274], ["T1068"]],
  [[276, 732], ["T1574"]],
  [[426, 427], ["T1574.001"]],
  [[428], ["T1574.009"]],
  [[494, 829, 830, 1357], ["T1195.001"]],
  [[937, 1035, 1104, 1395], [WEB, "T1210"]],
  [[640], ["T1078"]],
  [[532], ["T1552.001", "T1005"]],
  [[921, 922], ["T1552.001", "T1528"]],
  [[400, 405, 770, 799, 1333], ["T1499.003"]],
];

const BY_WORDS: [words: RegExp, techniques: string[]][] = [
  [/\bkerberoast\w*/i, ["T1558.003"]],
  [/\bas-?rep[- ]roast\w*/i, ["T1558.004"]],
  [/\bgolden ticket\b/i, ["T1558.001"]],
  [/\bdcsync\b/i, ["T1003.006"]],
  [/\bntds\.dit\b/i, ["T1003.003"]],
  [/\b(lsass|mimikatz)\b/i, ["T1003.001"]],
  [/\bpass[- ]the[- ]hash\b/i, ["T1550.002"]],
  [/\bpass[- ]the[- ]ticket\b/i, ["T1550.003"]],
  [/\b(llmnr|nbt-ns|smb signing|smb relay|ntlm relay)\b/i, ["T1557.001"]],
  [/\b(ad ?cs|certificate templates?|esc\d{1,2})\b/i, ["T1649"]],
  [/\b(group policy preferences|cpassword)\b/i, ["T1552.006"]],
  [/\bunquoted service path\b/i, ["T1574.009"]],
  [/\bdll (hijack\w*|side-?load\w*)\b/i, ["T1574.001"]],
  [/\bpassword[- ]spray\w*/i, ["T1110.003"]],
  [/\bcredential stuffing\b/i, ["T1110.004"]],
  [/\b(brute[- ]forc\w+|rate limit\w*|lock-?out)\b/i, ["T1110"]],
  [/\b(weak|guessable|common) passwords?\b|\bsvake? passord\b/i, ["T1110.001"]],
  [/\b(default (passwords?|credentials|accounts?)|standardpassord\w*)\b/i, ["T1078.001"]],
  [/\b(mfa fatigue|push bombing)\b/i, ["T1621"]],
  [/\b(metadata (service|endpoint|api)|169\.254\.169\.254|imds(v1)?)\b/i, ["T1552.005"]],
  [/\b(s3 buckets?|public buckets?|storage buckets?|blob storage|blob containers?)\b/i, ["T1530"]],
  [/\b(cloudtrail|audit log(s|ging)?)\b.{0,40}\b(off|disabled|missing)\b/i, ["T1685.002"]],
  [/\b(container escape|docker\.sock|privileged containers?)\b/i, ["T1611"]],
  [/\bkubelet\b|\bdocker api\b/i, ["T1552.007"]],
  [/\b(subdomain takeover|dangling (dns|cname)\w*)\b/i, ["T1584.001"]],
  [/\b(zone transfer|axfr)\b/i, ["T1590.002"]],
  [/\b(user(name)? enumeration|account enumeration)\b/i, ["T1589.002"]],
  [/\b(directory listing|exposed \.git)\b/i, ["T1594"]],
  [/\bweb ?shells?\b/i, ["T1505.003"]],
  [/\b(remote code execution|rce|command injection|fjernkjøring)\b/i, [WEB, "T1059"]],
  [/\bsql[- ]?inje\w+/i, [WEB, "T1213"]],
  [/\b(cross-site scripting|xss)\b/i, ["T1059.007", "T1539"]],
  [/\b(server-side request forgery|ssrf)\b/i, [WEB, "T1552.005"]],
  [/\b(idor|broken access control)\b/i, [WEB, "T1213"]],
  [/\b(hard-?coded|secrets? in (the )?(git|repositor\w+|source|code))\b/i, ["T1552.001"]],
  [/\bprivate keys?\b/i, ["T1552.004"]],
  [/\b(session (hijack\w*|fixation|cookies?)|stolen cookies?)\b/i, ["T1539"]],
  [/\b(forged? (tokens?|cookies?|jwts?)|alg.{0,3}none|jwt secret)\b/i, ["T1606"]],
  [/\b(dmarc|spf record)\b/i, ["T1684.002", "T1566"]],
  [/\bphishing\b/i, ["T1566"]],
  [/\bmacros?\b/i, ["T1204.002"]],
  [/\bsudo(ers)?\b/i, ["T1548.003"]],
  [/\bsetuid|\bsuid\b/i, ["T1548.001"]],
  [/\buac bypass\b/i, ["T1548.002"]],
  [/\b(privilege escalation|local admin(istrator)?)\b/i, ["T1068"]],
  [/\b(remote desktop|rdp)\b/i, ["T1021.001"]],
  [/\bwinrm\b/i, ["T1021.006"]],
  [/\b(exposed|open|public) ssh\b/i, ["T1133", "T1021.004"]],
  [/\b(vpn|remote access)\b/i, ["T1133"]],
  [/\b(network|file|smb) shares?\b/i, ["T1135", "T1039"]],
  [/\bsnmp\b/i, ["T1602"]],
  [/\b(dependency confusion|supply chain|typosquat\w*)\b/i, ["T1195.001"]],
  [/\b(outdated|unsupported|end[- ]of[- ]life)\b|\bcve-\d{4}-\d{4,7}\b|\b(missing|without)\b.{0,30}\b(patch(es)?|security updates?)\b/i, [WEB, "T1210"]],
  [/\b(refresh|access|bearer|oauth) tokens?\b/i, ["T1528"]],
  [/\bdenial[- ]of[- ]service\b/i, ["T1499"]],
];

/** For the test: every one has to be in the list. */
export const SUGGESTED = [...new Set([...BY_CWE, ...BY_WORDS].flatMap(([, ids]) => ids))];

export interface Suggestion {
  id: string;
  name: string;
  tactics: string[];
  /** What in the finding it comes from: "CWE-89", "“SQL injection” in the title". */
  why: string;
}

/** The best first: from the weakness, then from the title, then from the rest. Never one that the finding has, or has more exactly. */
export function suggest(f: { cwe: string; title: string; description?: string; steps?: string; impact?: string }, chosen: Pick<Mark, "id">[], most = 5): Suggestion[] {
  const out = new Map<string, Suggestion>();
  const has = (id: string) => chosen.some((m) => m.id === id || parentOf(m.id) === id);
  const add = (ids: string[], why: string) => {
    for (const id of ids) {
      const t = find(id);
      if (t && !has(id) && !out.has(id)) out.set(id, { id, name: nameOf(t), tactics: t.tactics.map((i) => TACTICS[i]!.name), why });
    }
  };
  const cwe = Number(/\d+/.exec(f.cwe)?.[0]);
  if (cwe) for (const [cwes, ids] of BY_CWE) if (cwes.includes(cwe)) add(ids, `CWE-${cwe}`);
  const text = [f.description, f.steps, f.impact].filter(Boolean).join("\n").slice(0, 60_000);
  for (const [where, what] of [["the title", f.title], ["the text", text]] as const)
    for (const [words, ids] of BY_WORDS) {
      const found = words.exec(what)?.[0];
      if (found) add(ids, `“${found.replace(/\s+/g, " ").slice(0, 40)}” in ${where}`);
    }
  return [...out.values()].slice(0, most);
}
