// Classification catalogues for findings: the CWE weaknesses pentesters
// actually report, and the OWASP Top 10 lists they map to.

export interface CatalogEntry {
  id: string;
  name: string;
}

export const OWASP_TOP10_2021: CatalogEntry[] = [
  { id: "A01:2021", name: "Broken Access Control" },
  { id: "A02:2021", name: "Cryptographic Failures" },
  { id: "A03:2021", name: "Injection" },
  { id: "A04:2021", name: "Insecure Design" },
  { id: "A05:2021", name: "Security Misconfiguration" },
  { id: "A06:2021", name: "Vulnerable and Outdated Components" },
  { id: "A07:2021", name: "Identification and Authentication Failures" },
  { id: "A08:2021", name: "Software and Data Integrity Failures" },
  { id: "A09:2021", name: "Security Logging and Monitoring Failures" },
  { id: "A10:2021", name: "Server-Side Request Forgery" },
];

export const OWASP_API_TOP10_2023: CatalogEntry[] = [
  { id: "API1:2023", name: "Broken Object Level Authorization" },
  { id: "API2:2023", name: "Broken Authentication" },
  { id: "API3:2023", name: "Broken Object Property Level Authorization" },
  { id: "API4:2023", name: "Unrestricted Resource Consumption" },
  { id: "API5:2023", name: "Broken Function Level Authorization" },
  { id: "API6:2023", name: "Unrestricted Access to Sensitive Business Flows" },
  { id: "API7:2023", name: "Server Side Request Forgery" },
  { id: "API8:2023", name: "Security Misconfiguration" },
  { id: "API9:2023", name: "Improper Inventory Management" },
  { id: "API10:2023", name: "Unsafe Consumption of APIs" },
];

export const OWASP_CATEGORIES: CatalogEntry[] = [...OWASP_TOP10_2021, ...OWASP_API_TOP10_2023];

export function owaspName(id: string | null | undefined): string {
  return OWASP_CATEGORIES.find((c) => c.id === id)?.name ?? "";
}

export const CWE_COMMON: CatalogEntry[] = [
  { id: "20", name: "Improper Input Validation" },
  { id: "22", name: "Path Traversal" },
  { id: "74", name: "Injection" },
  { id: "77", name: "Command Injection" },
  { id: "78", name: "OS Command Injection" },
  { id: "79", name: "Cross-site Scripting" },
  { id: "89", name: "SQL Injection" },
  { id: "90", name: "LDAP Injection" },
  { id: "91", name: "XML Injection" },
  { id: "94", name: "Code Injection" },
  { id: "116", name: "Improper Encoding or Escaping of Output" },
  { id: "117", name: "Improper Output Neutralization for Logs" },
  { id: "200", name: "Exposure of Sensitive Information to an Unauthorized Actor" },
  { id: "209", name: "Error Message Containing Sensitive Information" },
  { id: "250", name: "Execution with Unnecessary Privileges" },
  { id: "256", name: "Plaintext Storage of a Password" },
  { id: "269", name: "Improper Privilege Management" },
  { id: "284", name: "Improper Access Control" },
  { id: "285", name: "Improper Authorization" },
  { id: "287", name: "Improper Authentication" },
  { id: "295", name: "Improper Certificate Validation" },
  { id: "306", name: "Missing Authentication for Critical Function" },
  { id: "307", name: "Improper Restriction of Excessive Authentication Attempts" },
  { id: "311", name: "Missing Encryption of Sensitive Data" },
  { id: "312", name: "Cleartext Storage of Sensitive Information" },
  { id: "319", name: "Cleartext Transmission of Sensitive Information" },
  { id: "326", name: "Inadequate Encryption Strength" },
  { id: "327", name: "Use of a Broken or Risky Cryptographic Algorithm" },
  { id: "330", name: "Use of Insufficiently Random Values" },
  { id: "345", name: "Insufficient Verification of Data Authenticity" },
  { id: "346", name: "Origin Validation Error" },
  { id: "347", name: "Improper Verification of Cryptographic Signature" },
  { id: "352", name: "Cross-Site Request Forgery" },
  { id: "359", name: "Exposure of Private Personal Information" },
  { id: "362", name: "Race Condition" },
  { id: "384", name: "Session Fixation" },
  { id: "400", name: "Uncontrolled Resource Consumption" },
  { id: "425", name: "Direct Request (Forced Browsing)" },
  { id: "434", name: "Unrestricted Upload of File with Dangerous Type" },
  { id: "444", name: "HTTP Request Smuggling" },
  { id: "502", name: "Deserialization of Untrusted Data" },
  { id: "521", name: "Weak Password Requirements" },
  { id: "522", name: "Insufficiently Protected Credentials" },
  { id: "532", name: "Sensitive Information in Log File" },
  { id: "548", name: "Exposure of Information Through Directory Listing" },
  { id: "601", name: "Open Redirect" },
  { id: "611", name: "XML External Entity Reference" },
  { id: "613", name: "Insufficient Session Expiration" },
  { id: "614", name: "Sensitive Cookie Without 'Secure' Attribute" },
  { id: "639", name: "Authorization Bypass Through User-Controlled Key" },
  { id: "640", name: "Weak Password Recovery Mechanism" },
  { id: "643", name: "XPath Injection" },
  { id: "668", name: "Exposure of Resource to Wrong Sphere" },
  { id: "693", name: "Protection Mechanism Failure" },
  { id: "732", name: "Incorrect Permission Assignment for Critical Resource" },
  { id: "770", name: "Allocation of Resources Without Limits or Throttling" },
  { id: "778", name: "Insufficient Logging" },
  { id: "798", name: "Use of Hard-coded Credentials" },
  { id: "829", name: "Inclusion of Functionality from Untrusted Control Sphere" },
  { id: "841", name: "Improper Enforcement of Behavioral Workflow" },
  { id: "862", name: "Missing Authorization" },
  { id: "863", name: "Incorrect Authorization" },
  { id: "915", name: "Mass Assignment" },
  { id: "916", name: "Password Hash With Insufficient Computational Effort" },
  { id: "917", name: "Expression Language Injection" },
  { id: "918", name: "Server-Side Request Forgery" },
  { id: "922", name: "Insecure Storage of Sensitive Information" },
  { id: "942", name: "Permissive Cross-domain Policy with Untrusted Domains" },
  { id: "1004", name: "Sensitive Cookie Without 'HttpOnly' Flag" },
  { id: "1021", name: "Improper Restriction of Rendered UI Layers (Clickjacking)" },
  { id: "1104", name: "Use of Unmaintained Third Party Components" },
  { id: "1188", name: "Insecure Default Initialization of Resource" },
  { id: "1236", name: "CSV Injection" },
  { id: "1275", name: "Sensitive Cookie with Improper SameSite Attribute" },
  { id: "1333", name: "Inefficient Regular Expression Complexity" },
  { id: "1336", name: "Server-Side Template Injection" },
  { id: "1390", name: "Weak Authentication" },
  { id: "1392", name: "Use of Default Credentials" },
  { id: "1395", name: "Dependency on Vulnerable Third-Party Component" },
];

export function cweName(id: string | number | null | undefined): string {
  if (id == null || id === "") return "";
  const key = String(id).replace(/^CWE-/i, "");
  return CWE_COMMON.find((c) => c.id === key)?.name ?? "";
}

export function cweLabel(id: string | number | null | undefined): string {
  if (id == null || id === "") return "";
  const key = String(id).replace(/^CWE-/i, "");
  const name = cweName(key);
  return name ? `CWE-${key}: ${name}` : `CWE-${key}`;
}

/** The page about a weakness; "" for one that isn't in the list. */
export const cweLink = (id: string): string => (cweName(id) ? `https://cwe.mitre.org/data/definitions/${id}.html` : "");

/** OWASP's page about a category. Their addresses follow from the id and the name, except for one. */
export function owaspLink(id: string): string {
  const name = owaspName(id);
  if (!name) return "";
  const api = /^API(\d+):/.exec(id);
  if (api) return `https://owasp.org/API-Security/editions/2023/en/0xa${Number(api[1]).toString(16)}-${name.toLowerCase().replaceAll(" ", "-")}/`;
  return `https://owasp.org/Top10/2021/${id.replace(":", "_")}-${name.replaceAll(" ", "_")}${id === "A10:2021" ? "_(SSRF)" : ""}/`;
}

/** The pages about a weakness and a category that aren't among a finding's references, also not under another address. */
export function missingLinks(cwe: string, owasp: string, references: string[]): string[] {
  const page = (url: string) => `/${url.split("/").filter(Boolean).at(-1)}`;
  return [cweLink(cwe), owaspLink(owasp)].filter((url) => url && !references.some((r) => r.includes(page(url))));
}
