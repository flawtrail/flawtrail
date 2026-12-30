import type { Permission } from "./permissions";

// A demo is an installation with example data that anybody may walk into
// (docs/OPERATIONS.md, "A public demo"). It starts over every half hour.

/** Who visitors can be. They are people of the example data (packages/db/src/seed/org.ts). */
export const DEMO_PEOPLE = [
  { as: "lead", email: "ingrid.solberg@nordlys.example", name: "Ingrid Solberg", role: "Security lead", says: "Plans the tests, triages findings from agents, reviews findings and delivers the report." },
  { as: "tester", email: "aisha.rahman@nordlys.example", name: "Aisha Rahman", role: "Pentester", says: "Writes findings with evidence, works with two AI agents and retests the fixes." },
  { as: "owner", email: "maria.haugen@nordlys.example", name: "Maria Haugen", role: "System owner", says: "Tracks the fixes on two systems, requests retests and accepts risk." },
  { as: "customer", email: "kari.vik@fjellnett.example", name: "Kari Vik", role: "Customer contact", says: "Works at a customer, and only sees what was delivered to them." },
] as const;
export type DemoPerson = (typeof DEMO_PEOPLE)[number]["as"];

/**
 * What anybody can do in a demo, whatever their role says. Left out is what reaches
 * beyond the work itself: accounts, settings, installing plugins, themes, agents, AI and imports.
 */
export const DEMO_PERMISSIONS: readonly Permission[] = [
  "engagements.view_all", "engagements.manage", "findings.write", "findings.review", "reports.deliver", "reports.word", "retests.perform", "inbox.triage",
  "systems.view_all", "inventory.view", "inventory.view_all", "inventory.export", "inventory.edit", "inventory.review", "remediation.manage", "risk.accept", "comments.write", "insights.view", "audit.view",
];
