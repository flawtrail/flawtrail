// Permission catalogue. Roles are named permission sets stored in the
// database; handlers gate on permissions, never on role names.
//
// Most permissions are scoped: without `engagements.view_all` a person only
// reaches the engagements they are a member of, and without
// `systems.view_all` only the systems they own. The server applies that
// scoping (server/utils/access.ts); this file only names what can be granted.

export const PERMISSIONS = {
  "engagements.view_all": "See every engagement, not only the ones you're on",
  "engagements.manage": "Plan engagements: scope, team, dates and status",
  "engagements.lock": "Lock delivered engagements away with a passphrase and unlock them, where they are the lead or manage every engagement",
  "findings.write": "Write findings, evidence and notes on your engagements",
  "findings.review": "Approve findings in QA",
  "reports.deliver": "Deliver reports and release findings to system owners",
  "reports.word": "Download reports as Word, to go on writing in. Everybody else gets the PDF",
  "retests.perform": "Retest fixes and record the result",
  "imports.run": "Import scanner results into triage",
  "inbox.triage": "Sort the shared inbox: give what was reported an engagement and a system, or dismiss it",
  "agent.submit": "Submit findings, evidence and notes through the agent API (they land in triage)",
  "systems.view_all": "See every system and its released findings",
  "systems.manage": "Add systems and choose their owners",
  "remediation.manage": "Track remediation on findings for your systems",
  "risk.accept": "Accept the risk of a finding on your systems",
  "comments.write": "Comment on findings",
  "library.manage": "Maintain finding templates, checklists, snippets and search synonyms",
  "components.manage": "Build report components",
  "fields.manage": "Define custom fields",
  "themes.manage": "Design report themes",
  "ai.use": "Use the AI writing assistant",
  "insights.view": "See statistics and export CSV",
  "audit.view": "Read the audit log",
  "agents.manage": "Create AI agents and issue API tokens",
  "users.manage": "Manage people, vendors and roles, up to what they may do themselves",
  "settings.manage": "Manage organisation settings, SLAs, sign-in, AI providers, email and webhooks, and see the status page",
  "plugins.manage": "Install plugins, decide what they may do and fill in their settings",
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export const PERMISSION_GROUPS: { label: string; permissions: Permission[] }[] = [
  { label: "Testing", permissions: ["engagements.view_all", "engagements.manage", "engagements.lock", "findings.write", "findings.review", "reports.deliver", "reports.word", "retests.perform", "imports.run", "inbox.triage", "agent.submit"] },
  { label: "Systems and remediation", permissions: ["systems.view_all", "systems.manage", "remediation.manage", "risk.accept", "comments.write"] },
  { label: "Library and design", permissions: ["library.manage", "components.manage", "fields.manage", "themes.manage"] },
  { label: "Assistance and insight", permissions: ["ai.use", "insights.view", "audit.view"] },
  { label: "Administration", permissions: ["agents.manage", "users.manage", "settings.manage", "plugins.manage"] },
];

/** What an agent's token can be allowed besides reading, which it always is. Whoever makes the token chooses. */
export const TOKEN_RIGHTS = ["findings", "log", "imports", "engagements"] as const;
export type TokenRight = (typeof TOKEN_RIGHTS)[number];

/**
 * What somebody who works at a customer can be allowed, whatever their role
 * says: to see what was released to that customer, and to work on the fixes.
 */
export const CUSTOMER_PERMISSIONS: readonly Permission[] = ["systems.view_all", "remediation.manage", "risk.accept", "comments.write", "insights.view", "reports.word"];

/** These reach over every customer, so they aren't for a colleague who works for some of them only. */
export const EVERYWHERE_PERMISSIONS: readonly Permission[] = ["components.manage", "fields.manage", "themes.manage", "audit.view", "agents.manage", "users.manage", "settings.manage", "plugins.manage"];

export interface BuiltinRole {
  key: string;
  name: string;
  description: string;
  permissions: Permission[];
  /** Only for agent accounts (API tokens, no sign-in). */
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
    description: "Plans engagements, runs QA, delivers reports, keeps the library and agents.",
    permissions: [
      "engagements.view_all", "engagements.manage", "engagements.lock", "findings.write", "findings.review", "reports.deliver", "reports.word", "retests.perform", "imports.run", "inbox.triage",
      "systems.view_all", "systems.manage", "remediation.manage", "comments.write",
      "library.manage", "components.manage", "fields.manage", "themes.manage", "ai.use", "insights.view", "audit.view", "agents.manage",
    ],
  },
  {
    key: "pentester",
    name: "Pentester",
    description: "In-house tester. Sees every engagement, writes findings on the ones they're on.",
    permissions: [
      "engagements.view_all", "findings.write", "reports.word", "retests.perform", "imports.run", "systems.view_all", "comments.write", "library.manage", "ai.use", "insights.view",
    ],
  },
  {
    key: "consultant",
    name: "External consultant",
    description: "Tester from a hired consultancy. Only the engagements they're on.",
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
    description: "Fixes findings: sees those they were asked to fix, themselves or in a group, and those on systems they work on. Can't accept a risk.",
    permissions: ["remediation.manage", "comments.write"],
  },
  {
    key: "customer",
    name: "Customer contact",
    description: "Somebody at a customer. Sees everything delivered to their company, tracks the fixes, requests retests and accepts risk.",
    permissions: ["systems.view_all", "remediation.manage", "risk.accept", "comments.write", "insights.view"],
  },
  {
    key: "agent",
    name: "AI agent",
    description: "Machine account. Submits findings, evidence and notes to its engagements through the API; a person triages them.",
    permissions: ["agent.submit", "imports.run"],
    agent: true,
  },
  {
    key: "viewer",
    name: "Viewer",
    description: "Reads released findings, systems and statistics. For management.",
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
