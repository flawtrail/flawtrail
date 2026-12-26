// Which language a piece of code is in, when nobody said. Rules rather than
// statistics: those call a sentence SQL and a list of files Ruby. What fits no
// rule, such as the output of a scanner, stays plain.

const COMMANDS = [
  "curl", "wget", "nmap", "masscan", "ffuf", "gobuster", "feroxbuster", "nuclei", "httpx", "subfinder", "sqlmap", "nikto", "wpscan", "testssl(?:\\.sh)?", "hydra", "hashcat", "john",
  "openssl", "dig", "nslookup", "whois", "nc", "ncat", "socat", "ssh", "scp", "smbclient", "ldapsearch", "netexec", "nxc", "impacket-\\w+", "mosquitto_(?:pub|sub)", "redis-cli", "psql", "mysql",
  "docker", "kubectl", "helm", "aws", "gcloud", "az", "git", "npm", "npx", "pip3?", "apt(?:-get)?", "adb", "frida", "jq", "grep", "sed", "awk", "cat", "echo", "chmod", "sudo", "python3?", "node",
].join("|");

/** The first that fits. Those that could be taken for another come later. */
const RULES: [string, RegExp][] = [
  ["http", /^\s*(?:[A-Z]{3,10} \S+ HTTP\/\d(?:\.\d)?|HTTP\/\d(?:\.\d)? \d{3}\b)/],
  ["php", /^\s*<\?(?:php\b|=)/],
  ["xml", /^\s*<(?:\?xml|!doctype|!--|\/?[a-z][\w:-]*[\s/>])/i],
  ["diff", /^(?:diff --git |@@ -\d|--- \S.*\n\+\+\+ \S)/m],
  ["json", /^\s*(?:\{\s*(?:"|\}\s*$)|\[\s*(?:[{["]|-?\d))/],
  ["bash", /^\s*#!.*\b(?:ba|z|k)?sh\b/],
  ["python", /^(?:#!.*\bpython|from [\w.]+ import \S|import [\w.]+(?: as \w+)?(?:, *[\w.]+)*[ \t]*$|def \w+\(.*\).*:[ \t]*$)/m],
  ["go", /^package \w+[ \t]*$/m],
  ["csharp", /^using [\w.]+;[ \t]*$/m],
  ["java", /^[ \t]*(?:import [\w.*]+;|package [\w.]+;|(?:public|private|protected) (?:(?:static|final|abstract) )*(?:class|interface|void|[A-Z]\w*)\b)/m],
  ["sql", /^\s*(?:select\s+(?:distinct\s+)?(?:\*|[\w."`]+(?:\([^)]{0,200}\))?(?:\s+as\s+\w+)?(?:\s*,|\s+from\b))|insert\s+into\b|update\s+\S+\s+set\b|delete\s+from\b|(?:create|alter|drop)\s+(?:table|view|user|role|database|function|index)\b)/i],
  // With what came back: only the lines somebody typed are coloured.
  ["shell", /^(?:[\w.-]+@[\w.-]+[^\n$#]{0,60})?\$ \S/m],
  ["bash", new RegExp(`^[ \\t]*(?:${COMMANDS})[ \\t]+\\S|^(?:export[ \\t]+)?[A-Za-z_]\\w*=(?:\\$\\(|["'$])`, "m")],
  ["javascript", /^[ \t]*(?:(?:export |async )*(?:const|let|var|function|class) [\w${[]|import .+ from ["']|(?:await )?fetch\(|(?:document|window|console)\.\w+)/m],
  ["yaml", /^(?:---[ \t]*\n)?[\w./-]+:(?:[ \t]*\n[ \t]*(?:- |[\w./-]+:)|[ \t]+\S.*\n(?:[\w./-]+:.*\n)*[\w./-]+:[ \t]*\n[ \t]+)/],
];
/** What it is shows at the start. */
const LOOK_AT = 4000;

export function detectLanguage(code: string): string | null {
  const start = code.slice(0, LOOK_AT);
  return RULES.find(([, looks]) => looks.test(start))?.[0] ?? null;
}
