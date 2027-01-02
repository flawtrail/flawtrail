import type { TokenRight } from "@flawtrail/core";
import type { McpToolName } from "./agent-tools";
import type { SessionUser } from "./auth";
import { sayError } from "./say";

// What an agent may do here is decided in one place, for the REST API, the MCP
// endpoint, the tools of plugins and files that come later. Its key or
// connection has to allow it, and its role too. Where it may do it is another
// question: agentEngagement in agent.ts. An API key of a person is treated the
// same: it does what an agent does, and never more than they may themselves.

const NOT_THIS = { findings: "agent.noFindings", report: "agent.noReport", log: "agent.noLog", imports: "agent.noImports", engagements: "agent.noEngagements", themes: "agent.noThemes", inventory: "agent.noInventory", inventory_read: "agent.noInventoryRead" } as const satisfies Record<TokenRight, string>;

/** Why this agent may not do that, as the error to answer with. Null: it may. */
export function agentRefusal(agent: SessionUser, right: TokenRight) {
  const person = agent.actsFor;
  if (!agent.rights?.includes(right)) {
    if (person?.via === "app") return sayError(403, readsOnly(agent) && right !== "inventory_read" ? "agent.connectionReadOnly" : right === "report" ? "agent.connectionNoReport" : right === "themes" ? "agent.connectionNoThemes" : right === "inventory" || right === "inventory_read" ? "agent.connectionNoInventory" : "agent.someEngagements");
    return sayError(403, agent.rights?.length ? NOT_THIS[right] : "agent.readOnly");
  }
  if (!can(agent, "agent.submit")) return sayError(403, "agent.role");
  if (right === "imports" && !can(agent, "imports.run")) return sayError(403, "agent.roleImports");
  if (right === "engagements" && person && !can(person, "engagements.manage")) return sayError(403, "agent.personMayNotPlan", { name: person.name });
  if (right === "themes" && !(agent.givenBy && mayGiveThemes(agent.givenBy))) return sayError(403, "agent.giverMayNotDesign");
  if ((right === "inventory" || right === "inventory_read") && !(agent.givenBy && mayGiveInventory(agent.givenBy, right))) return sayError(403, "agent.giverMayNotInventory");
  return null;
}
/** It changes nothing anywhere. */
export const readsOnly = (agent: SessionUser): boolean => !agent.rights?.some((r) => r !== "inventory_read");
/** One of these is enough. */
export const agentMay = (agent: SessionUser, ...rights: readonly TokenRight[]): boolean => rights.some((r) => !agentRefusal(agent, r));

/** Whether a tool is in its list: one that only reads, or that its key or connection allows. */
export const agentMayUse = (agent: SessionUser, tool: McpToolName): boolean => {
  const needs = toolNeeds(tool);
  // A picture or original API document goes with an asset that is there, and only who can read there may know that it is.
  if ((tool === "add_asset_screenshot" || tool === "report_api_schema" || tool === "add_asset_relationship" || tool === "remove_asset_relationship") && !agentMay(agent, "inventory_read")) return false;
  return !needs || agentMay(agent, ...needs);
};

export function assertAgentMay(agent: SessionUser, ...rights: readonly [TokenRight, ...TokenRight[]]): void {
  if (!agentMay(agent, ...rights)) throw agentRefusal(agent, rights[0])!;
}

/**
 * Who an engagement that this agent makes belongs to: they lead it, and it is made with their rights, as those are now.
 * That is who connected the app, who owns the agent, or whose own key it is.
 */
export async function plannerFor(agent: SessionUser): Promise<SessionUser> {
  assertAgentMay(agent, "engagements");
  if (agent.actsFor) return agent.actsFor;
  const owner = (await db.User.where({ id: agent.id }).select("id").include("owner", (u) => u.with(ACCOUNT)).first())?.owner;
  if (!owner) throw sayError(403, "agent.nobodyLeads");
  if (!mayLeadFor(owner)) throw sayError(403, "agent.ownerMayNotPlan", { name: owner.name });
  return accountOf(owner);
}

/** They are let in to customers that this person isn't, and so is an agent that makes engagements for them. */
export function reachesMore(owner: Parameters<typeof accountOf>[0], actor: SessionUser): boolean {
  const { customers } = accountOf(owner);
  return !!actor.customers && (!customers || customers.some((id) => !actor.customers!.includes(id)));
}

/** Whether somebody may let an agent into all that its owner can write in: the owner, and whoever can open all of that too. */
export const mayFollow = (owner: Parameters<typeof accountOf>[0], actor: SessionUser): boolean => owner.isActive && (owner.id === actor.id || (managesAll(actor) && !reachesMore(owner, actor)));

/**
 * Whether somebody can let an agent, a key or an app make and edit report themes: only who designs them here. They are the whole
 * organisation's, so nobody from a consultancy can, and nobody who is let in to some customers only (viewerOf in packages/db).
 */
export const mayGiveThemes = (person: SessionUser): boolean => person.kind === "human" && !person.outside && !person.vendorId && can(person, "themes.manage");

/** Whether somebody can let an agent, a key or an app into the asset inventory: only who can do the same there (`add` in inventory.ts), and nobody from a consultancy. */
export const mayGiveInventory = (person: SessionUser, right: "inventory" | "inventory_read"): boolean => person.kind === "human" && !person.outside && !person.vendorId && can(person, "inventory.view_all") && (right === "inventory_read" || can(person, "inventory.edit"));

/** Whether they can lead what an agent of theirs makes. */
export const mayLeadFor = (owner: Parameters<typeof accountOf>[0]): boolean => owner.isActive && owner.kind === "human" && can(accountOf(owner), "engagements.manage");
