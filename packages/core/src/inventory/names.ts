// Names of hosts and domains, so that Portal.Aster.example. and portal.aster.example are one.

/** portal.aster.example, or null for what can't be one. *.aster.example keeps its star. A name in other letters is kept as DNS has it (xn--…). */
export function domainKey(raw: string): string | null {
  const text = raw.trim().replace(/\.$/, "").toLowerCase();
  const star = text.startsWith("*.") ? "*." : "";
  const bare = text.slice(star.length);
  if (!bare || bare.length > 253 || /[\s/@:?#\\]/.test(bare)) return null;
  // The browser and Node do the same here: IDNA.
  const host = /^[\x21-\x7e]+$/.test(bare) ? bare : URL.parse(`http://${bare}`)?.hostname;
  if (!host || !host.split(".").every((l) => /^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/.test(l))) return null;
  // 10.1.2.3 isn't a name, and neither is 10.1.
  return /^\d+$/.test(host.split(".").at(-1)!) ? null : star + host;
}

/** A name with a dot in it, that DNS can know. portal-01 is only what a machine is called. */
export const isDomain = (raw: string): boolean => domainKey(raw)?.includes(".") ?? false;

/** What a machine is called: portal-01, or its whole name. */
export const hostKey = (raw: string): string | null => domainKey(raw);

export interface Hosting {
  provider: string;
  region: string;
}
const HOSTS: [RegExp, (m: RegExpExecArray) => Hosting][] = [
  [/\.([a-z]{2}(?:-[a-z]+)+-\d)\.compute\.amazonaws\.com(?:\.cn)?$/, (m) => ({ provider: "aws", region: m[1]! })],
  [/\.compute-1\.amazonaws\.com$/, () => ({ provider: "aws", region: "us-east-1" })],
  [/\.([a-z]{2}(?:-[a-z]+)+-\d)\.elb\.amazonaws\.com$/, (m) => ({ provider: "aws", region: m[1]! })],
  [/\.([a-z]+\d?)\.cloudapp\.azure\.com$/, (m) => ({ provider: "azure", region: m[1]! })],
  [/\.bc\.googleusercontent\.com$/, () => ({ provider: "gcp", region: "" })],
  [/\.r\.cloudfront\.net$/, () => ({ provider: "cloudfront", region: "" })],
  [/\.(?:clients\.)?your-server\.de$/, () => ({ provider: "hetzner", region: "" })],
];
/** Who hosts an address, when the name it goes by says so: ec2-203-0-113-9.eu-north-1.compute.amazonaws.com. */
export function hostingOf(name: string): Hosting | null {
  for (const [re, read] of HOSTS) {
    const m = re.exec(name);
    if (m) return read(m);
  }
  return null;
}

/** What people call them. Others are shown as the source wrote them. */
export const PROVIDERS: Record<string, string> = {
  aws: "Amazon AWS", azure: "Microsoft Azure", gcp: "Google Cloud", cloudfront: "Amazon CloudFront", cloudflare: "Cloudflare", hetzner: "Hetzner", ovh: "OVHcloud",
  digitalocean: "DigitalOcean", akamai: "Akamai", fastly: "Fastly", oracle: "Oracle Cloud", linode: "Akamai Linode", scaleway: "Scaleway", vultr: "Vultr", ibm: "IBM Cloud", alibaba: "Alibaba Cloud",
};
const KNOWN: [RegExp, string][] = [
  [/amazon|\baws\b/i, "aws"], [/microsoft|azure/i, "azure"], [/google/i, "gcp"], [/cloudflare/i, "cloudflare"], [/hetzner/i, "hetzner"], [/\bovh/i, "ovh"], [/digital ?ocean/i, "digitalocean"],
  [/linode/i, "linode"], [/akamai/i, "akamai"], [/fastly/i, "fastly"], [/oracle/i, "oracle"], [/scaleway|online s\.?a\.?s/i, "scaleway"], [/vultr|choopa|constant company/i, "vultr"], [/alibaba|aliyun/i, "alibaba"],
];
/** "AMAZON-02" and "Amazon.com, Inc." are both aws. */
export const providerKey = (raw: string): string => {
  const text = raw.trim();
  return text.toLowerCase() in PROVIDERS ? text.toLowerCase() : (KNOWN.find(([re]) => re.test(text))?.[1] ?? text);
};
export const providerName = (key: string): string => PROVIDERS[key] ?? key;
