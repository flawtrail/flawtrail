import type { H3Event } from "h3";
import { toolInputSchema, toolName, type PluginTool, type ToolInput } from "@flawtrail/plugin-kit";
import { z } from "zod";
import { AgentInputError, agentZodMessage } from "../agent-tools";
import type { SessionUser } from "../auth";
import { activePlugins, type ActivePlugin } from "./active";
import { aboutTool, placeOfTool } from "./place";
import { askPerson } from "./requests";
import { pluginHttpError, runPlugin } from "./run";

// Tools of plugins, beside Flawtrail's own at /api/mcp and /api/v1. An agent
// reaches no more through one than without: every call it makes runs with the
// agent's rights (calls.ts) and within the tool's level. One that asks first
// only puts a request on people's list (requests.ts).

export interface AgentTool {
  /** What agents call it: the plugin's id, "_" and the tool's own. */
  name: string;
  plugin: ActivePlugin;
  tool: PluginTool;
}

const maySubmit = (agent: SessionUser) => agent.tokenScope === "write" && can(agent, "agent.submit");

/** The tools this agent can use now. One that can only read never sees the others. */
export async function toolsFor(agent: SessionUser): Promise<AgentTool[]> {
  const all = await everyTool();
  return maySubmit(agent) ? all : all.filter((t) => t.tool.level === "read");
}
const everyTool = async (): Promise<AgentTool[]> => (await activePlugins()).filter((p) => p.agentTools).flatMap((plugin) => plugin.package.manifest.tools.map((tool) => ({ name: toolName(plugin.id, tool.id), plugin, tool })));

/** What an agent reads about it. */
export function describeTool({ name, plugin, tool }: AgentTool) {
  const { $schema: _, ...inputSchema } = z.toJSONSchema(toolInputSchema(tool, true), { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
  const waits = tool.level === "ask" ? " Calling it doesn't do this yet: a person reads what you filled in, may change it, and decides. list_my_requests tells you what came of it." : "";
  return { name, title: tool.title, description: `${tool.description}${waits} From the plugin ${plugin.package.manifest.name}.`, level: tool.level, inputSchema };
}

export type ToolAnswer = { level: "read" | "write"; answer: unknown; from: string } | { level: "ask"; request: Awaited<ReturnType<typeof askPerson>> };

/** Uses a tool for an agent. Null when there is no such tool. */
export async function useTool(event: H3Event, agent: SessionUser, name: string, given: unknown): Promise<ToolAnswer | null> {
  const found = (await everyTool()).find((t) => t.name === name);
  if (!found) return null;
  const { plugin, tool } = found;
  if (tool.level !== "read" && !maySubmit(agent)) deny(agent.actsFor ? "This connection is read-only. To use this tool, connect again and choose Read and submit." : "This token is read-only.");
  await throttle(event, `plugin-tool:${agent.id}`, { limit: 120, windowMs: 60_000, lockMs: 30_000 });
  const input = readToolInput(tool, given);
  const place = await placeOfTool(agent, plugin, tool, input);
  if (tool.level === "ask") return { level: "ask", request: await askPerson(event, agent, found, input, place) };

  const answer = await runPlugin(plugin, { kind: "tool", name: tool.id, input, person: agent, event, level: tool.level }).catch((e) => pluginHttpError(plugin, e));
  if (tool.level === "write") await recordActivity(event, { actor: agent, ...aboutTool("used_plugin", plugin, tool, place) });
  return { level: tool.level, answer: answer ?? null, from: plugin.package.manifest.name };
}

export function readToolInput(tool: PluginTool, given: unknown): ToolInput {
  const r = toolInputSchema(tool, true).safeParse(given ?? {});
  if (!r.success) throw new AgentInputError(agentZodMessage(r.error));
  return r.data as ToolInput;
}
