import type { AwayKind } from "@flawtrail/core";

// The fictional organisation a fresh installation is seeded with: Nordlys
// Energi, a regional power and grid company. Its security team tests its own
// systems and hires Fjord Security AS for some engagements. It also tests for two
// smaller grid companies, its customers. Every name,
// address and domain is invented (domains use the reserved .example TLD).

export const ORG_NAME = "Nordlys Energi";
export const ORG_DOMAIN = "nordlys.example";

export const VENDOR = {
  key: "fjord",
  name: "Fjord Security AS",
  contactName: "Lars Eriksen",
  contactEmail: "lars.eriksen@fjordsecurity.example",
  notes: "Framework agreement 2026–2028. Payments and external infrastructure tests.",
};

export const CUSTOMERS = [
  { key: "FJELL", name: "Fjellnett", contactName: "Kari Vik", contactEmail: "kari.vik@fjellnett.example", notes: "Yearly agreement: one web test and one retest. They want the report a week before the board meets.", created: -190 },
  { key: "KYST", name: "Kystkraft", contactName: "Per Holm", contactEmail: "per.holm@kystkraft.example", notes: "First test this winter.", created: -20 },
  // These have an asset inventory (inventory.ts).
  { key: "ASTER", name: "Aster AS", contactName: "Ingrid Lund", contactEmail: "ingrid.lund@aster.example", notes: "Shops, an online shop and the network between them. We keep their inventory.", created: -240 },
  { key: "ORBIT", name: "Orbit AS", contactName: "Marit Moen", contactEmail: "marit.moen@orbit.example", notes: "A warehouse that uses the same private addresses as Aster.", created: -120 },
  { key: "HAVSUND", name: "Havsund Ferries", contactName: "Tor Eide", contactEmail: "tor.eide@havsund.example", notes: "Everything is in the cloud.", created: -80 },
];

export interface PersonSpec {
  key: string;
  email: string;
  name: string;
  role: string;
  title: string;
  phone?: string;
  vendor?: boolean;
  /** The customer they work at. */
  customer?: string;
  /** The only customers they work for. */
  worksFor?: string[];
  agent?: { description: string; owner: string };
}

/** When people can't test, in days from now. It shows where the organisation lets people add it. */
export const AWAY: { who: string; kind: AwayKind; name?: string; start: number; end: number }[] = [
  { who: "aisha", kind: "holiday", start: 9, end: 16 },
  { who: "sofie", kind: "conference", name: "Nordic Security Days", start: 27, end: 28 },
  { who: "ingrid", kind: "training", name: "Cloud incident response", start: 33, end: 35 },
];

/** The admin account comes from SEED_ADMIN_EMAIL; everyone else is listed here. */
export const PEOPLE: PersonSpec[] = [
  { key: "ingrid", email: `ingrid.solberg@${ORG_DOMAIN}`, name: "Ingrid Solberg", role: "security_lead", title: "Head of offensive security", phone: "+47 00 00 00 11" },
  { key: "jonas", email: `jonas.berg@${ORG_DOMAIN}`, name: "Jonas Berg", role: "pentester", title: "Penetration tester" },
  { key: "aisha", email: `aisha.rahman@${ORG_DOMAIN}`, name: "Aisha Rahman", role: "pentester", title: "Senior penetration tester" },
  { key: "lars", email: "lars.eriksen@fjordsecurity.example", name: "Lars Eriksen", role: "consultant", title: "Principal consultant", phone: "+47 00 00 00 21", vendor: true },
  { key: "sofie", email: "sofie.lund@fjordsecurity.example", name: "Sofie Lund", role: "consultant", title: "Security consultant", vendor: true },
  { key: "emil", email: "emil.aas@fjordsecurity.example", name: "Emil Aas", role: "consultant", title: "Security consultant", vendor: true, worksFor: ["KYST"] },
  { key: "kari", email: "kari.vik@fjellnett.example", name: "Kari Vik", role: "customer", title: "IT manager", phone: "+47 00 00 00 31", customer: "FJELL" },
  { key: "lund", email: "ingrid.lund@aster.example", name: "Ingrid Lund", role: "customer", title: "Senior engineer, Platform", phone: "+47 00 00 00 24", customer: "ASTER" },
  { key: "maria", email: `maria.haugen@${ORG_DOMAIN}`, name: "Maria Haugen", role: "system_owner", title: "Product owner, customer portal and app", phone: "+47 00 00 00 12" },
  { key: "henrik", email: `henrik.moe@${ORG_DOMAIN}`, name: "Henrik Moe", role: "system_owner", title: "Tech lead, customer portal" },
  { key: "ida", email: `ida.nygaard@${ORG_DOMAIN}`, name: "Ida Nygaard", role: "developer", title: "Developer, customer portal" },
  { key: "mikkel", email: `mikkel.sand@${ORG_DOMAIN}`, name: "Mikkel Sand", role: "developer", title: "Developer, customer portal" },
  { key: "erik", email: `erik.dahl@${ORG_DOMAIN}`, name: "Erik Dahl", role: "system_owner", title: "Head of payments", phone: "+47 00 00 00 13" },
  { key: "tor", email: `tor.bakken@${ORG_DOMAIN}`, name: "Tor Bakken", role: "system_owner", title: "Platform engineer, payments" },
  { key: "nina", email: `nina.pedersen@${ORG_DOMAIN}`, name: "Nina Pedersen", role: "system_owner", title: "Manager, OT and metering systems", phone: "+47 00 00 00 14" },
  { key: "silje", email: `silje.nilsen@${ORG_DOMAIN}`, name: "Silje Nilsen", role: "system_owner", title: "IT infrastructure manager" },
  { key: "ole", email: `ole.strand@${ORG_DOMAIN}`, name: "Ole Strand", role: "viewer", title: "Chief information security officer" },
  {
    key: "recon",
    email: `recon-agent@agents.${ORG_DOMAIN}`,
    name: "Recon agent",
    role: "agent",
    title: "Attack surface mapping",
    agent: {
      description: "Maps the attack surface of active engagements: subdomains, open ports, exposed services and API documentation. Proposes findings for anything that looks exposed by mistake.",
      owner: "ingrid",
    },
  },
  {
    key: "fuzzer",
    email: `api-fuzzer@agents.${ORG_DOMAIN}`,
    name: "API fuzzing agent",
    role: "agent",
    title: "API fuzzing",
    agent: {
      description: "Fuzzes API parameters from the OpenAPI specification with two test accounts and reports server errors and authorization differences between them.",
      owner: "aisha",
    },
  },
];

export interface SystemSpec {
  key: string;
  name: string;
  description: string;
  kind: string;
  criticality: string;
  dataLabel: string;
  url: string;
  tags: string[];
  businessUnit?: string;
  /** Whose it is, when it isn't the organisation's own. */
  customer?: string;
  /** Tested again after so many months, when that isn't what the organisation says. */
  retestMonths?: number;
  owners: [person: string, role: "owner" | "technical"][];
  ownerGroups?: [group: string, role: "owner" | "technical"][];
}

/** People who fix things together. */
export const GROUPS = [{ key: "portal-devs", name: "Portal developers", description: "Build and run the customer portal and its API.", members: ["henrik", "ida", "mikkel"], created: -300 }];

export const SYSTEMS: SystemSpec[] = [
  {
    key: "PORTAL",
    name: "Customer portal",
    description: "Min side: where 312 000 private and business customers see consumption, invoices and contracts.",
    kind: "web_app",
    criticality: "high",
    dataLabel: "confidential",
    url: `https://minside.${ORG_DOMAIN}`,
    tags: ["customer-facing", "personal-data"],
    businessUnit: "Retail",
    owners: [["maria", "owner"], ["henrik", "technical"]],
    ownerGroups: [["portal-devs", "technical"]],
  },
  {
    key: "PAY",
    name: "Payments API",
    description: "Card and invoice payments for the portal, the app and partner merchants. PCI DSS scope.",
    kind: "api",
    criticality: "critical",
    dataLabel: "strictly-confidential",
    url: `https://pay-api.${ORG_DOMAIN}`,
    tags: ["pci", "partner-facing"],
    businessUnit: "Retail",
    owners: [["erik", "owner"], ["tor", "technical"]],
  },
  {
    key: "APP",
    name: "Mobile app",
    description: "Nordlys for Android and iOS: live consumption, price alerts and payments.",
    kind: "mobile_app",
    criticality: "high",
    dataLabel: "confidential",
    url: "",
    tags: ["customer-facing", "personal-data"],
    businessUnit: "Retail",
    owners: [["maria", "owner"]],
  },
  {
    key: "METER",
    name: "Smart meter backend",
    description: "Collects hourly readings from 280 000 smart meters and serves them to the app and the portal.",
    kind: "api",
    criticality: "critical",
    dataLabel: "confidential",
    url: `https://meter-api.${ORG_DOMAIN}`,
    tags: ["grid", "personal-data"],
    businessUnit: "Grid",
    owners: [["nina", "owner"]],
  },
  {
    key: "SCADA",
    name: "SCADA historian",
    description: "Stores process data from the hydro plants and the regional grid. Read by planning and maintenance.",
    kind: "ot",
    criticality: "critical",
    dataLabel: "strictly-confidential",
    url: "",
    tags: ["ot", "grid", "nis2"],
    businessUnit: "Production",
    retestMonths: 3,
    owners: [["nina", "owner"]],
  },
  {
    key: "VPN",
    name: "Remote access VPN",
    description: "Remote access for employees and suppliers.",
    kind: "infrastructure",
    criticality: "high",
    dataLabel: "internal",
    url: `https://vpn.${ORG_DOMAIN}`,
    tags: ["internet-facing"],
    businessUnit: "Corporate IT",
    owners: [["silje", "owner"]],
  },
  {
    key: "INTRA",
    name: "Intranet",
    description: "News, handbooks and the employee directory.",
    kind: "web_app",
    criticality: "low",
    dataLabel: "internal",
    url: `https://intra.${ORG_DOMAIN}`,
    tags: [],
    businessUnit: "Corporate IT",
    owners: [["silje", "owner"]],
  },
  {
    key: "HR",
    name: "HR system",
    description: "Payroll, absence and employee records (SaaS).",
    kind: "saas",
    criticality: "medium",
    dataLabel: "strictly-confidential",
    url: "",
    tags: ["personal-data", "saas"],
    businessUnit: "Corporate IT",
    owners: [["silje", "owner"]],
  },
  {
    key: "FNWEB",
    name: "Fjellnett customer pages",
    description: "Where 18 000 grid customers see outages, consumption and their grid invoices.",
    kind: "web_app",
    criticality: "high",
    dataLabel: "confidential",
    url: "https://min.fjellnett.example",
    tags: ["customer-facing"],
    customer: "FJELL",
    owners: [],
  },
  {
    key: "KKAPI",
    name: "Kystkraft outage API",
    description: "Outages and planned work, read by the website and by the municipalities.",
    kind: "api",
    criticality: "medium",
    dataLabel: "internal",
    url: "https://api.kystkraft.example",
    tags: ["partner-facing"],
    customer: "KYST",
    owners: [],
  },
  {
    key: "APORTAL",
    name: "Aster customer portal",
    description: "Where customers of the shops see their orders, receipts and points.",
    kind: "web_app",
    criticality: "high",
    dataLabel: "confidential",
    url: "https://portal.aster.example",
    tags: ["customer-facing"],
    customer: "ASTER",
    owners: [["lund", "technical"]],
  },
  {
    key: "AIDENT",
    name: "Aster sign-in",
    description: "Accounts and sign-in for the portal, the online shop and the staff.",
    kind: "web_app",
    criticality: "high",
    dataLabel: "confidential",
    url: "https://accounts.aster.example",
    tags: ["customer-facing"],
    customer: "ASTER",
    owners: [],
  },
  {
    key: "ACORE",
    name: "Aster core API",
    description: "Orders, stock and prices, for the tills and the online shop.",
    kind: "api",
    criticality: "high",
    dataLabel: "internal",
    url: "https://api.aster.example",
    tags: ["partner-facing"],
    customer: "ASTER",
    owners: [],
  },
];

/** Classification labels for engagements and systems (theme labels). */
export const LABELS = [
  { key: "internal", name: "Internal", color: "#ffffff", background: "#1f5a6e" },
  { key: "confidential", name: "Confidential", color: "#ffffff", background: "#a8443a" },
  { key: "strictly-confidential", name: "Strictly confidential", color: "#ffffff", background: "#6b1d2a" },
];

/** Fields of its own that this organisation added. */
export const FIELDS = [
  { entity: "engagement", key: "approach", label: "Approach", type: "select", options: ["Black box", "Grey box", "White box"], help: "What the testers knew and had access to.", order: 1 },
  { entity: "engagement", key: "change_ticket", label: "Change approval", type: "text", help: "The change request that approves testing in production.", order: 2 },
  { entity: "engagement", key: "cost_centre", label: "Cost centre", type: "text", help: "", order: 3 },
  { entity: "finding", key: "exploited", label: "Exploited during the test", type: "boolean", help: "Whether the testers demonstrated the impact, not only the weakness.", order: 1 },
  { entity: "system", key: "business_unit", label: "Business unit", type: "select", options: ["Retail", "Grid", "Production", "Corporate IT"], help: "", order: 1 },
] as const;
