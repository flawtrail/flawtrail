// Systems: the organisation's own inventory. Findings attach to a system, so
// its owners see everything open on it, across every engagement and year.

export const CRITICALITIES = ["critical", "high", "medium", "low"] as const;
export type Criticality = (typeof CRITICALITIES)[number];

export const CRITICALITY_META: Record<Criticality, { label: string; description: string }> = {
  critical: { label: "Critical", description: "Outage or compromise stops the business or endangers people." },
  high: { label: "High", description: "Customer-facing or holds sensitive data." },
  medium: { label: "Medium", description: "Important internally, limited exposure." },
  low: { label: "Low", description: "Little data, little exposure." },
};

export const SYSTEM_KINDS = ["web_app", "api", "mobile_app", "infrastructure", "saas", "ot", "identity", "other"] as const;
export type SystemKind = (typeof SYSTEM_KINDS)[number];

export const SYSTEM_KIND_META: Record<SystemKind, { label: string; icon: string }> = {
  web_app: { label: "Web application", icon: "app-window" },
  api: { label: "API", icon: "braces" },
  mobile_app: { label: "Mobile app", icon: "smartphone" },
  infrastructure: { label: "Infrastructure", icon: "server" },
  saas: { label: "SaaS", icon: "cloud" },
  ot: { label: "Industrial control", icon: "factory" },
  identity: { label: "Identity", icon: "key-round" },
  other: { label: "Other", icon: "box" },
};

export const OWNER_ROLES = ["owner", "technical"] as const;
export type OwnerRole = (typeof OWNER_ROLES)[number];

export const OWNER_ROLE_META: Record<OwnerRole, { label: string; description: string }> = {
  owner: { label: "System owner", description: "Accountable for the system and its risks. Can accept risk." },
  technical: { label: "Technical contact", description: "Fixes findings and requests retests." },
};

/** System keys prefix references and appear in lists: PAY, PORTAL, SCADA. */
export const SYSTEM_KEY_PATTERN = /^[A-Z][A-Z0-9]{1,9}$/;
