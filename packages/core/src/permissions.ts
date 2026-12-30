// Permission catalogue. Roles are named permission sets stored in the
// database; handlers gate on permissions, never on role names.
//
// Most permissions are scoped: without `engagements.view_all` a person only
// reaches the engagements they are a member of, and without
// `systems.view_all` only the systems they own. The server applies that
// scoping (server/utils/access.ts); this file only names what can be granted.

export const PERMISSIONS = {
  "engagements.view_all": "See all engagements, not only the ones they're on",
  "engagements.manage": "Create and manage engagements: scope, team, dates and status",
  "engagements.lock": "Lock and unlock delivered engagements they lead, or all of them if they manage all engagements",
  "findings.write": "Write findings, evidence and notes on their engagements",
  "findings.review": "Approve findings in QA",
  "reports.deliver": "Deliver reports and release findings to system owners",
  "reports.word": "Download reports as Word. Everyone else can only download the PDF",
  "retests.perform": "Retest fixes and record the result",
  "imports.run": "Import scanner results into triage",
  "inbox.triage": "Triage the shared inbox: move reports to an engagement and system, or dismiss them",
  "agent.submit": "Submit findings, evidence and notes through the agent API. Findings go to triage",
  "systems.view_all": "See all systems and their released findings",
  "systems.manage": "Add systems and choose their owners",
  "inventory.view": "See the asset inventory, for the systems they can see",
  "inventory.view_all": "See the whole asset inventory of the customers they work for",
  "inventory.edit": "Add and change assets, with tags, notes and screenshots, and import scans into the inventory",
  "inventory.export": "Download assets from the inventory as files, such as CSV, JSON and target lists for Nmap",
  "inventory.review": "Decide what is taken over from agents, scans and plugins, and merge assets",
  "inventory.originals": "See screenshots before anything was blacked out, and all that a source sent",
  "inventory.manage": "Set up the asset inventory: fields, sources, access and how long things are kept",
  "remediation.manage": "Track remediation of findings on their systems",
  "risk.accept": "Accept the risk of findings on their systems",
  "comments.write": "Comment on findings",
  "library.manage": "Maintain finding templates, checklists, snippets and search synonyms",
  "components.manage": "Build report components",
  "fields.manage": "Define custom fields",
  "themes.manage": "Design report themes",
  "ai.use": "Use the AI writing assistant",
  "insights.view": "See statistics and export CSV",
  "audit.view": "Read the audit log",
  "agents.manage": "Create AI agents and manage API keys",
  "users.manage": "Manage people, consultancies and roles, up to their own permissions",
  "settings.manage": "Manage organisation settings, SLAs, sign-in, AI providers, email, webhooks and backups, and see the status page",
  "plugins.manage": "Install plugins, approve their permissions and change their settings",
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export const PERMISSION_GROUPS: { label: string; permissions: Permission[] }[] = [
  { label: "Testing", permissions: ["engagements.view_all", "engagements.manage", "engagements.lock", "findings.write", "findings.review", "reports.deliver", "reports.word", "retests.perform", "imports.run", "inbox.triage", "agent.submit"] },
  { label: "Systems and remediation", permissions: ["systems.view_all", "systems.manage", "remediation.manage", "risk.accept", "comments.write"] },
  { label: "Asset inventory", permissions: ["inventory.view", "inventory.view_all", "inventory.export", "inventory.edit", "inventory.review", "inventory.originals", "inventory.manage"] },
  { label: "Library and design", permissions: ["library.manage", "components.manage", "fields.manage", "themes.manage"] },
  { label: "AI and insights", permissions: ["ai.use", "insights.view", "audit.view"] },
  { label: "Administration", permissions: ["agents.manage", "users.manage", "settings.manage", "plugins.manage"] },
];

/** What an API key can be allowed besides reading, which it always is. Whoever creates the key chooses. */
export const TOKEN_RIGHTS = ["findings", "report", "log", "imports", "engagements", "themes", "inventory", "inventory_read"] as const;
export type TokenRight = (typeof TOKEN_RIGHTS)[number];

/**
 * What somebody who works at a customer can be allowed, whatever their role
 * says: to see what was released to that customer, and to work on the fixes.
 */
export const CUSTOMER_PERMISSIONS: readonly Permission[] = ["systems.view_all", "remediation.manage", "risk.accept", "comments.write", "insights.view", "reports.word", "inventory.view", "inventory.view_all", "inventory.export"];

/** These reach over every customer, so they aren't for a colleague who works for some of them only. */
export const EVERYWHERE_PERMISSIONS: readonly Permission[] = ["components.manage", "fields.manage", "themes.manage", "audit.view", "agents.manage", "users.manage", "settings.manage", "plugins.manage", "inventory.manage"];

export interface BuiltinRole {
  key: string;
  name: string;
  description: string;
  permissions: Permission[];
  /** Only for agent accounts (API keys, no sign-in). */
  agent?: boolean;
}

export const BUILTIN_ROLES: BuiltinRole[] = [
  {
    key: "admin",
    name: "Admin",
    description: "Everything, including people, sign-in and AI settings.",
    permissions: ALL_PERMISSIONS,
  },
  {
    key: "security_lead",
    name: "Security lead",
    description: "Plans engagements, reviews findings, delivers reports, and manages the library and agents.",
    permissions: [
      "engagements.view_all", "engagements.manage", "engagements.lock", "findings.write", "findings.review", "reports.deliver", "reports.word", "retests.perform", "imports.run", "inbox.triage",
      "systems.view_all", "systems.manage", "inventory.view", "inventory.view_all", "inventory.export", "inventory.edit", "inventory.review", "inventory.originals", "remediation.manage", "comments.write",
      "library.manage", "components.manage", "fields.manage", "themes.manage", "ai.use", "insights.view", "audit.view", "agents.manage",
    ],
  },
  {
    key: "pentester",
    name: "Pentester",
    description: "In-house tester. Sees all engagements and writes findings on the ones they're on.",
    permissions: [
      "engagements.view_all", "findings.write", "reports.word", "retests.perform", "imports.run", "systems.view_all", "inventory.view", "inventory.view_all", "inventory.export", "inventory.edit", "comments.write", "library.manage", "ai.use", "insights.view",
    ],
  },
  {
    key: "consultant",
    name: "External consultant",
    description: "Tester from a consultancy. Only sees the engagements they're on.",
    permissions: ["findings.write", "reports.word", "retests.perform", "imports.run", "comments.write", "ai.use"],
  },
  {
    key: "system_owner",
    name: "System owner",
    description: "Sees released findings on their systems, tracks the fixes, requests retests and accepts risk.",
    permissions: ["remediation.manage", "risk.accept", "comments.write"],
  },
  {
    key: "developer",
    name: "Developer",
    description: "Fixes findings. Sees the findings assigned to them or their groups, and those on their systems. Can't accept risk.",
    permissions: ["remediation.manage", "comments.write"],
  },
  {
    key: "customer",
    name: "Customer contact",
    description: "A contact at a customer. Sees everything delivered to their company, tracks the fixes, requests retests and accepts risk.",
    permissions: ["systems.view_all", "remediation.manage", "risk.accept", "comments.write", "insights.view"],
  },
  {
    key: "agent",
    name: "AI agent",
    description: "Machine account. Submits findings, evidence and notes to its engagements through the API. A person triages the findings.",
    permissions: ["agent.submit", "imports.run"],
    agent: true,
  },
  {
    key: "viewer",
    name: "Viewer",
    description: "Sees released findings, systems and statistics. For management.",
    permissions: ["systems.view_all", "insights.view"],
  },
];

/** The role of plugin accounts. Those are only names in the history: nobody signs in with one. */
export const PLUGIN_ROLE = "plugin";

export function isPermission(v: string): v is Permission {
  return v in PERMISSIONS;
}

export function hasPermission(granted: readonly string[] | null | undefined, p: Permission): boolean {
  return !!granted && granted.includes(p);
}

/** A role somebody can be booked for tests with. Without this right they couldn't write down what they find. */
export const isTesterRole = (role: { permissions: readonly string[] }): boolean => hasPermission(role.permissions, "findings.write");
/** A role for planning engagements. */
export const isPlannerRole = (role: { permissions: readonly string[] }): boolean => hasPermission(role.permissions, "engagements.manage");
