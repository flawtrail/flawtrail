// Which kind of hash is this? By its shape alone, so where several kinds look
// the same the answer has all of them, the most likely first.
//
// Mode numbers: https://hashcat.net/wiki/doku.php?id=example_hashes
// John's names: FORMAT_LABEL in https://github.com/openwall/john

export interface HashType {
  name: string;
  /** What hashcat -m takes, in every version. */
  hashcat?: number;
  /** The number hashcat 8 lists it under, when it has a new one. The old one still works. */
  hashcat8?: number;
  /** What john --format takes. Left out when it isn't certain. */
  john?: string;
}
interface Rule {
  test: RegExp;
  types: HashType[];
  hint?: string;
}
export interface Identified {
  hash: string;
  types: HashType[];
  hint: string;
}

const MAX_LINES = 50;
/** Kerberos tickets are a few thousand characters. */
const MAX_LENGTH = 20_000;

const type = (name: string, hashcat?: number, john?: string, hashcat8?: number): HashType => ({ name, hashcat, john, hashcat8 });
const hex = (digits: number, after = "") => new RegExp(`^[0-9a-f]{${digits}}${after}$`, "i");

const MD5 = type("MD5", 0, "Raw-MD5");
const NTLM = type("NTLM", 1000, "NT");
const MD4 = type("MD4", 900, "Raw-MD4");
const LM = type("LM", 3000, "LM");
const SHA1 = type("SHA-1", 100, "Raw-SHA1");
const POSTGRES = type("PostgreSQL (MD5)", 12);

const CHALLENGE = "This is the answer to a login challenge, not the stored hash.";
const NTLM_CHALLENGE = `${CHALLENGE} You can crack or relay it, but not use it for pass the hash.`;
const RC4 = "Encryption type 23 is RC4, the quickest one to crack.";
const AES = "This is AES, much slower to crack than RC4 (type 23).";
const ORDER = "In hashcat the numbers differ by where the salt goes: before or after the password. Try both.";
const NOTHING = "This is the hash of an empty password.";
const NO_LM = "This is the LM hash of nothing. The account has no LM hash, so use its NTLM hash.";
const EMPTY_NTLM = /^31d6cfe0d16ae931b73c59d7e0c089c0$/i;
const EMPTY_LM = /^(?:aad3b435b51404ee){1,2}$/i;

// The first rule that fits counts, so the exact ones are at the top. Every
// pattern is anchored and never has two ways to match the same text.
const RULES: Rule[] = [
  // Empty passwords are worth knowing before anybody starts cracking.
  { test: EMPTY_NTLM, types: [NTLM, MD4], hint: NOTHING },
  { test: EMPTY_LM, types: [LM], hint: NO_LM },
  { test: /^d41d8cd98f00b204e9800998ecf8427e$/i, types: [MD5], hint: NOTHING },
  { test: /^da39a3ee5e6b4b0d3255bfef95601890afd80709$/i, types: [SHA1], hint: NOTHING },
  { test: /^e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855$/i, types: [type("SHA-256", 1400, "Raw-SHA256")], hint: NOTHING },

  // Unix
  {
    test: /^\$2[abxy]?\$\d\d\$[./A-Za-z0-9]{53}$/,
    types: [type("bcrypt", 3200, "bcrypt"), type("bcrypt of an MD5", 25600), type("bcrypt of a SHA-1", 25800), type("bcrypt of a SHA-256", 30600), type("bcrypt of a SHA-512", 28400)],
    hint: "Nearly always plain bcrypt. Some applications hash the password before bcrypt, and that looks the same.",
  },
  { test: /^\$wp\$2y\$\d\d\$[./A-Za-z0-9]{53}$/, types: [type("WordPress 6.8 and later (bcrypt)", 35500)] },
  { test: /^\$1\$[^$]{0,8}\$[./A-Za-z0-9]{22}$/, types: [type("md5crypt (Unix, Cisco type 5)", 500, "md5crypt")] },
  { test: /^\$apr1\$[^$]{0,8}\$[./A-Za-z0-9]{22}$/, types: [type("Apache MD5 (htpasswd)", 1600, "md5crypt")] },
  { test: /^\$5\$(?:rounds=\d+\$)?[^$]{0,16}\$[./A-Za-z0-9]{43}$/, types: [type("sha256crypt (Unix)", 7400, "sha256crypt")] },
  { test: /^\$6\$(?:rounds=\d+\$)?[^$]{0,16}\$[./A-Za-z0-9]{86}$/, types: [type("sha512crypt (Unix)", 1800, "sha512crypt")] },
  { test: /^\$y\$/, types: [type("yescrypt (current Linux)", 36100)], hint: "Slow on purpose. Only try short lists." },
  { test: /^\$gy\$/, types: [type("gost-yescrypt", 36200)], hint: "Slow on purpose. Only try short lists." },
  { test: /^\$7\$/, types: [type("scrypt (Unix)", 36300, "scrypt")] },
  { test: /^\$sm3\$/, types: [type("sm3crypt", 35100, "SM3crypt")] },
  { test: /^\$md5[,$]/, types: [type("Sun MD5 (Solaris)", 3300, "SunMD5")] },
  { test: /^\$sha1\$\d+\$/, types: [type("sha1crypt (NetBSD, Juniper)", 15100, "sha1crypt", 40038)] },
  { test: /^_[./A-Za-z0-9]{19}$/, types: [type("BSDi crypt, extended DES", 12400, "bsdicrypt")] },
  { test: /^\{smd5\}/, types: [type("AIX MD5", 6300, "md5crypt")] },
  { test: /^\{ssha1\}\d\d\$/, types: [type("AIX SHA-1", 6700, undefined, 40017)] },
  { test: /^\{ssha256\}\d\d\$/, types: [type("AIX SHA-256", 6400, undefined, 40015)] },
  { test: /^\{ssha512\}\d\d\$/, types: [type("AIX SHA-512", 6500, undefined, 40016)] },
  { test: /^\$ml\$\d+\$/, types: [type("macOS 10.8 and later, PBKDF2-SHA512", 7100, "PBKDF2-HMAC-SHA512", 40018)] },
  { test: /^grub\.pbkdf2\.sha512\./, types: [type("GRUB 2, PBKDF2-SHA512", 7200, "PBKDF2-HMAC-SHA512", 40019)] },

  // Windows and Active Directory
  { test: /^[^:]*::[^:]*:[0-9a-f]{0,48}:[0-9a-f]{48}:[0-9a-f]{16}$/i, types: [type("NetNTLMv1", 5500, "netntlm")], hint: NTLM_CHALLENGE },
  { test: /^[^:]*::[^:]*:[0-9a-f]{16}:[0-9a-f]{32}:[0-9a-f]+$/i, types: [type("NetNTLMv2", 5600, "netntlmv2")], hint: NTLM_CHALLENGE },
  { test: /^\$DCC2\$/i, types: [type("Domain cached credentials 2, mscash2", 2100, "mscash2")], hint: "A login that Windows keeps for when no domain controller answers. Slow to crack, and no use for pass the hash." },
  { test: /^\$krb5tgs\$23\$/, types: [type("Kerberos TGS-REP, type 23 (Kerberoasting)", 13100, "krb5tgs")], hint: RC4 },
  { test: /^\$krb5tgs\$17\$/, types: [type("Kerberos TGS-REP, type 17 (Kerberoasting)", 19600, "krb5tgs-sha1")], hint: AES },
  { test: /^\$krb5tgs\$18\$/, types: [type("Kerberos TGS-REP, type 18 (Kerberoasting)", 19700, "krb5tgs-sha1")], hint: AES },
  { test: /^\$krb5tgs\$3\$/, types: [type("Kerberos TGS-REP, type 3 (DES)", 38500)] },
  { test: /^\$krb5asrep\$17\$/, types: [type("Kerberos AS-REP, type 17 (AS-REP roasting)", 32100, "krb5asrep")], hint: AES },
  { test: /^\$krb5asrep\$18\$/, types: [type("Kerberos AS-REP, type 18 (AS-REP roasting)", 32200, "krb5asrep")], hint: AES },
  { test: /^\$krb5asrep\$23\$/, types: [type("Kerberos AS-REP, type 23 (AS-REP roasting)", 18200, "krb5asrep")], hint: RC4 },
  { test: /^\$krb5pa\$23\$/, types: [type("Kerberos pre-authentication, type 23", 7500, "krb5pa-md5")], hint: RC4 },
  { test: /^\$krb5pa\$17\$/, types: [type("Kerberos pre-authentication, type 17", 19800)], hint: AES },
  { test: /^\$krb5pa\$18\$/, types: [type("Kerberos pre-authentication, type 18", 19900)], hint: AES },
  { test: /^\$krb5db\$17\$/, types: [type("Kerberos key, type 17", 28800)] },
  { test: /^\$krb5db\$18\$/, types: [type("Kerberos key, type 18", 28900)] },
  { test: /^v1;PPH1_MD4,/, types: [type("Azure AD Connect sync", 12800, "azuread", 40037)] },

  // Databases
  { test: /^\*[0-9a-f]{40}$/i, types: [type("MySQL 4.1 and later", 300, "mysql-sha1")], hint: "hashcat wants it without the star." },
  { test: /^\$mysql\$A\$/, types: [type("MySQL 8 (caching_sha2_password)", 7401)] },
  { test: /^\$mysqlna\$/, types: [type("MySQL login challenge", 11200)], hint: CHALLENGE },
  { test: /^0x0100[0-9a-f]{88}$/i, types: [type("Microsoft SQL Server 2000", 131, "mssql")] },
  { test: /^0x0100[0-9a-f]{48}$/i, types: [type("Microsoft SQL Server 2005 and 2008", 132, "mssql05")] },
  { test: /^0x0200[0-9a-f]{136}$/i, types: [type("Microsoft SQL Server 2012 to 2022", 1731, "mssql12")] },
  { test: /^0x0300[0-9a-f]{136}$/i, types: [type("Microsoft SQL Server 2025", 36601)] },
  { test: /^0xc007[0-9a-f]{80}$/i, types: [type("Sybase ASE", 8000, "sybasease")] },
  { test: /^md5[0-9a-f]{32}$/, types: [POSTGRES], hint: "The user name is the salt. hashcat wants the 32 digits after md5, a colon and the user name." },
  { test: /^SCRAM-SHA-256\$\d+:/, types: [type("PostgreSQL (SCRAM-SHA-256)", 28600, undefined, 40055)] },
  { test: /^\$postgres\$/, types: [type("PostgreSQL login challenge", 11100, "postgres")], hint: CHALLENGE },
  { test: /^S:[0-9a-f]{60}(?:;|$)/i, types: [type("Oracle 11 and later", 112, "oracle11")], hint: "hashcat wants the first 40 digits after S:, a colon and the last 20, which are the salt." },
  { test: /^(?:T:)?[0-9a-f]{160}$/i, types: [type("Oracle 12 and later", 12300, "Oracle12C", 40036)], hint: "hashcat wants it without T: at the start." },
  { test: /^\$mongodb-scram\$\*0\*/, types: [type("MongoDB (SCRAM-SHA-1)", 24100)] },
  { test: /^\$mongodb-scram\$\*1\*/, types: [type("MongoDB (SCRAM-SHA-256)", 24200, undefined, 40053)] },

  // Web applications and directories
  { test: /^\$[PH]\$[./A-Za-z0-9]{31}$/, types: [type("phpass (WordPress before 6.8, phpBB3)", 400, "phpass")] },
  { test: /^\$S\$[./A-Za-z0-9]{52}$/, types: [type("Drupal 7", 7900, "Drupal7", 40020)] },
  { test: /^pbkdf2_sha256\$\d+\$/, types: [type("Django (PBKDF2-SHA256)", 10000, undefined, 40022)] },
  { test: /^sha1\$[^$]*\$[0-9a-f]{40}$/, types: [type("Django (SHA-1)", 124)] },
  { test: /^argon2\$argon2(?:id|i|d)\$/, types: [type("Django (Argon2)", 34000, "Argon2")], hint: "Take away argon2 at the start, so that it begins with $argon2." },
  { test: /^\$argon2(?:id|i|d)\$/, types: [type("Argon2", 34000, "Argon2")], hint: "Slow on purpose. Only try short lists." },
  { test: /^SCRYPT:\d+:\d+:\d+:/, types: [type("scrypt", 8900)] },
  { test: /^\$pbkdf2-sha256\$/, types: [type("PBKDF2-SHA256 (Passlib)", 20300, "PBKDF2-HMAC-SHA256", 40043)] },
  { test: /^\$pbkdf2-sha512\$/, types: [type("PBKDF2-SHA512 (Passlib)", 20200, undefined, 40042)] },
  { test: /^\$pbkdf2\$/, types: [type("PBKDF2-SHA1 (Passlib)", 20400, undefined, 40044)] },
  { test: /^sha256:\d+:[^:]+:[^:]+$/, types: [type("PBKDF2-SHA256", 10900, undefined, 40024)] },
  { test: /^sha1:\d+:[^:]+:[^:]+$/, types: [type("PBKDF2-SHA1", 12000, undefined, 40032)] },
  { test: /^sha512:\d+:[^:]+:[^:]+$/, types: [type("PBKDF2-SHA512", 12100, undefined, 40034)] },
  { test: /^md5:\d+:[^:]+:[^:]+$/, types: [type("PBKDF2-MD5", 11900, undefined, 40031)] },
  { test: /^\{PKCS5S2\}/, types: [type("Atlassian (PBKDF2-SHA1)", 12001, "PBKDF2-HMAC-SHA1", 40033)] },
  { test: /^\{SHA\}[A-Za-z0-9+/]{27}=$/, types: [type("LDAP SHA-1, without a salt", 101)] },
  { test: /^\{SSHA\}/, types: [type("LDAP SHA-1, salted", 111, "Salted-SHA1")] },
  { test: /^\{SSHA256\}/, types: [type("LDAP SHA-256, salted", 1411)] },
  { test: /^\{SSHA512\}/, types: [type("LDAP SHA-512, salted", 1711, "SSHA512")] },
  { test: /^\$PHPS\$/, types: [type("PHPS", 2612, "phps")] },
  { test: /^\$B\$/, types: [type("MediaWiki", 3711, "mediawiki")] },
  { test: /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/, types: [type("JWT", 16500)], hint: "A token, not a hash. Its signature can be cracked when it uses HS256, HS384 or HS512. The JWT tab shows what is in it." },

  // Network equipment
  { test: /^\$8\$[./A-Za-z0-9]{14}\$[./A-Za-z0-9]{43}$/, types: [type("Cisco type 8 (PBKDF2-SHA256)", 9200, "PBKDF2-HMAC-SHA256", 40021)] },
  { test: /^\$9\$[./A-Za-z0-9]{14}\$[./A-Za-z0-9]{43}$/, types: [type("Cisco type 9 (scrypt)", 9300, "scrypt")] },
  { test: /^\$14\$/, types: [type("Cisco IOS ($14$)", 38200)] },
  { test: /^AK1[A-Za-z0-9+/]{43}=$/, types: [type("FortiGate", 7000)] },
  { test: /^SH2[A-Za-z0-9+/]{59}=$/, types: [type("FortiGate (SHA-256)", 26300, "fortigate256", 40054)] },
  { test: /^[0-9a-f]{100,600}:[0-9a-f]{40}$/i, types: [type("IPMI 2.0 RAKP", 7300, "RAKP")], hint: CHALLENGE },
  { test: /^WPA\*0[12]\*/, types: [type("Wi-Fi, WPA and WPA2 (PMKID or handshake)", 22000)] },

  // Files
  { test: /^\$office\$\*2007\*/, types: [type("Microsoft Office 2007", 9400)] },
  { test: /^\$office\$\*2010\*/, types: [type("Microsoft Office 2010", 9500)] },
  { test: /^\$office\$\*2013\*/, types: [type("Microsoft Office 2013 and later", 9600)] },
  { test: /^\$keepass\$\*4\*/, types: [type("KeePass (KDBX 4)", 34300)] },
  { test: /^\$keepass\$\*[12]\*/, types: [type("KeePass", 13400)] },
  { test: /^\$7z\$/, types: [type("7-Zip", 11600)] },
  { test: /^\$zip2\$/, types: [type("WinZip (AES)", 13600)] },
  { test: /^\$rar5\$/, types: [type("RAR 5", 13000)] },
  { test: /^\$bitlocker\$/, types: [type("BitLocker", 22100, "bitlocker")] },
  { test: /^\$ansible\$/, types: [type("Ansible Vault", 16900, "ansible")] },

  // Digits and a salt
  { test: /^[0-9a-f]{16}:[\w$#]{1,30}$/i, types: [type("Oracle 7 to 10", 3100, "oracle")], hint: "What comes after the colon is the user name." },
  { test: hex(32, ":[0-9a-f]{32}"), types: [type("Joomla before 2.5.18", 11), type("MD5 with a salt", 10), type("MD5 with a salt in front", 20), POSTGRES], hint: ORDER },
  {
    test: hex(32, ":.{1,128}"),
    types: [type("MD5 with a salt", 10), type("MD5 with a salt in front", 20), POSTGRES, type("Domain cached credentials, mscash", 1100, "mscash"), type("MyBB, Invision Power Board", 2811), type("vBulletin before 3.8.5", 2611)],
    hint: `${ORDER} For PostgreSQL and mscash the salt is the user name.`,
  },
  { test: hex(40, ":.{1,128}"), types: [type("SHA-1 with a salt", 110), type("SHA-1 with a salt in front", 120), type("Oracle 11 and later", 112, "oracle11"), type("Redmine", 4521)], hint: ORDER },
  { test: hex(64, ":.{1,128}"), types: [type("SHA-256 with a salt", 1410), type("SHA-256 with a salt in front", 1420)], hint: ORDER },
  { test: hex(128, ":.{1,128}"), types: [type("SHA-512 with a salt", 1710), type("SHA-512 with a salt in front", 1720)], hint: ORDER },

  // Only digits: the length is all there is to go by.
  { test: hex(16), types: [type("MySQL before 4.1", 200, "mysql"), { ...LM, name: "LM, one half" }, type("Oracle 7 to 10", 3100, "oracle"), type("Half of an MD5", 5100)], hint: "Where it comes from decides. For Oracle, hashcat also needs a colon and the user name." },
  { test: hex(16, "aad3b435b51404ee"), types: [LM, MD5, NTLM], hint: "The second half is the LM hash of nothing, so this is LM for a password of at most 7 characters." },
  { test: hex(32), types: [MD5, NTLM, MD4, LM, type("MD5 of an MD5", 2600)], hint: "MD5 and NTLM look exactly the same. From Windows or Active Directory it is NTLM, from a web application it is most likely MD5." },
  { test: hex(40), types: [SHA1, type("MySQL 4.1 and later, without the star", 300, "mysql-sha1"), type("SHA-1 of a SHA-1", 4500), type("RIPEMD-160", 6000)], hint: "These look the same. From a MySQL user table it is MySQL, otherwise most likely SHA-1." },
  { test: hex(48), types: [type("macOS 10.4 to 10.6", 122, "xsha")] },
  { test: hex(56), types: [type("SHA-224", 1300, "Raw-SHA224"), type("SHA3-224", 17300), type("Keccak-224", 17700)] },
  { test: hex(64), types: [type("SHA-256", 1400, "Raw-SHA256"), type("SHA3-256", 17400), type("Keccak-256", 17800), type("SM3", 31100), type("GOST R 34.11-94", 6900)], hint: "These look the same. Most likely SHA-256. Keccak-256 is common around Ethereum." },
  { test: hex(96), types: [type("SHA-384", 10800, "Raw-SHA384"), type("SHA3-384", 17500), type("Keccak-384", 17900)] },
  { test: hex(128), types: [type("SHA-512", 1700, "Raw-SHA512"), type("SHA3-512", 17600), type("Keccak-512", 18000), type("Whirlpool", 6100)], hint: "These look the same. Most likely SHA-512." },
  { test: hex(136), types: [type("macOS 10.7", 1722)] },

  // Short ones with letters of their own
  { test: /^(?:0\d|1[0-5])(?:[0-9A-F]{2}){4,25}$/, types: [type("Cisco type 7")], hint: "This isn't a hash, only a disguise. Every Cisco type 7 decoder gives the password back at once." },
  { test: /^[./A-Za-z0-9]{13}$/, types: [type("descrypt (old Unix)", 1500, "descrypt")], hint: "It only uses the first 8 characters of the password." },
  { test: /^[./A-Za-z0-9]{16}$/, types: [type("Cisco PIX", 2400, "pix-md5"), type("Cisco ASA", 2410, "asa-md5")], hint: "For ASA, hashcat also needs a colon and the salt, which comes from the user name." },
  { test: /^[./A-Za-z0-9]{16}:.{1,16}$/, types: [type("Cisco ASA", 2410, "asa-md5")] },
  { test: /^[./A-Za-z0-9]{43}$/, types: [type("Cisco type 4", 5700, "Raw-SHA256")] },
  { test: /^[!*]{1,2}$/, types: [], hint: "This account is locked. There is no password to crack." },
];

const find = (hash: string) => RULES.find((r) => r.test.test(hash));

function identifyLine(line: string): Identified[] {
  const whole = { hash: line, types: [], hint: "" };
  if (line.length > MAX_LENGTH) return [{ ...whole, hint: "This line is too long for a hash." }];

  // pwdump and secretsdump: name:number:LM:NT:::
  const [, lm, nt] = /^[^:]+:\d+:([0-9a-f]{32}):([0-9a-f]{32}):/i.exec(line) ?? [];
  if (lm && nt) {
    return [
      { hash: nt, types: [NTLM], hint: EMPTY_NTLM.test(nt) ? NOTHING : "" },
      { hash: lm, types: [LM], hint: EMPTY_LM.test(lm) ? NO_LM : "" },
    ];
  }

  // Lines from shadow have a name in front and days behind, those from htpasswd only a name.
  const shadow = /^[^:]+:([^:]+):\d*:\d*:/.exec(line)?.[1] ?? line;
  const named = line.slice(line.indexOf(":") + 1);
  for (const hash of [line, shadow, named, named.replace(/^\{crypt\}/i, "")]) {
    const rule = find(hash);
    if (rule) return [{ hash, types: rule.types, hint: rule.hint ?? "" }];
  }
  return [{ ...whole, hint: "No kind that we know fits. Check that it is complete, and that no line break is in the middle." }];
}

/** The likely kinds of each line. `left` is how many lines were too many. */
export function identify(text: string): { found: Identified[]; left: number } {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return { found: lines.slice(0, MAX_LINES).flatMap(identifyLine), left: Math.max(0, lines.length - MAX_LINES) };
}

export const hashcatText = ({ hashcat, hashcat8 }: HashType): string => (hashcat === undefined ? "–" : hashcat8 ? `${hashcat} (${hashcat8} in version 8)` : String(hashcat));

/** For the clipboard. */
export const asText = (found: Identified[]): string =>
  found.map(({ hash, types, hint }) => [hash, ...types.map((t) => `  ${t.name}: hashcat ${hashcatText(t)}, John ${t.john ?? "–"}`), ...(hint ? [`  ${hint}`] : [])].join("\n")).join("\n\n");
