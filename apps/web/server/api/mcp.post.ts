import type { H3Error } from "h3";
import type { z } from "zod";
import { requestsOf } from "../utils/plugins/requests";
import { describeTool, toolsFor, useTool } from "../utils/plugins/tools";

// MCP server for AI pentest agents (Streamable HTTP, stateless, JSON
// responses). Somebody lets an app in by signing in (utils/connections.ts), or
// it brings an agent's API token: Authorization: Bearer sk_…. The tools mirror
// /api/v1: read the engagement, submit findings to triage, attach evidence, log
// work, import scans, and report what has no engagement yet to the shared inbox.
// An app that was let in everywhere can make engagements too.
// Plugins add tools of their own (utils/plugins/tools.ts).

const MAX_BODY = 30 * 1024 * 1024;

function parseArgs<T extends z.ZodType>(schema: T, args: Record<string, unknown>): z.infer<T> {
  const r = schema.safeParse(args);
  if (!r.success) throw new AgentInputError(agentZodMessage(r.error));
  return r.data;
}

/** A thrown error as the text an agent can act on. */
function toolFailure(e: unknown): McpToolResult {
  if (e instanceof AgentInputError) return mcpToolError(e.message);
  const h = e as Partial<H3Error> | null;
  if (h && typeof h === "object" && typeof h.statusCode === "number" && h.statusCode < 500) return mcpToolError(h.statusMessage || h.message || "Refused.");
  console.error("[mcp] tool failed", e);
  return mcpToolError("Something went wrong on the server. Try again later.");
}

export default defineEventHandler(async (event) => {
  const me = await requireMcpCaller(event);
  const declared = Number(getHeader(event, "content-length") ?? 0);
  if (declared > MAX_BODY) throw createError({ statusCode: 413, statusMessage: "Request too large." });
  const raw = (await readRawBody(event, "utf8")) ?? "";
  if (raw.length > MAX_BODY) throw createError({ statusCode: 413, statusMessage: "Request too large." });

  const parsed = parseMcpBody(raw);
  if (!parsed.ok) {
    setResponseStatus(event, 400);
    return parsed.response;
  }

  const ctx: McpContext = {
    async listTools() {
      const added = await toolsFor(me);
      const asks = added.some((t) => t.tool.level === "ask");
      const hidden = new Set([...(asks ? [] : ["list_my_requests"]), ...(whyNoNewEngagements(me) ? ["create_engagement"] : [])]);
      return [...MCP_TOOLS.filter((t) => !hidden.has(t.name)), ...added.map((t) => mcpPluginTool(describeTool(t)))];
    },
    async callTool(name, args) {
      try {
        if (!isMcpTool(name)) {
          const used = await useTool(event, me, name, args);
          if (!used) throw unknownTool(name);
          return used.level === "ask" ? mcpToolText(used.request) : mcpPluginText(used.from, used.answer);
        }
        if (MCP_WRITE_TOOLS.has(name) && me.tokenScope !== "write") return mcpToolError(me.actsFor ? "This connection is read-only. To submit, connect again and choose Read and submit." : "This token is read-only.");
        switch (name) {
          case "list_engagements": {
            const a = parseArgs(MCP_INPUTS.list_engagements, args);
            return mcpToolText({ engagements: await listEngagementsFor(me, a.includeClosed) });
          }
          case "create_engagement": {
            const a = parseArgs(MCP_INPUTS.create_engagement, args);
            await throttle(event, `new-engagement:${me.id}`, { limit: 60, windowMs: 60 * 60_000, lockMs: 60_000 });
            const { audit, ...result } = await agentCreateEngagement(me, a);
            await recordActivity(event, { actor: me, ...audit });
            return mcpToolText(result);
          }
          case "get_engagement": {
            const a = parseArgs(MCP_INPUTS.get_engagement, args);
            return mcpToolText(await engagementBrief(me, a.engagementId));
          }
          case "list_findings": {
            const a = parseArgs(MCP_INPUTS.list_findings, args);
            return mcpToolText({ findings: await agentListFindings(me, a.engagementId, a.state) });
          }
          case "get_finding": {
            const a = parseArgs(MCP_INPUTS.get_finding, args);
            return mcpToolText(await agentReadFinding(me, a.findingId));
          }
          case "submit_finding": {
            const { engagementId, ...a } = parseArgs(MCP_INPUTS.submit_finding, args);
            const { audit, ...result } = await submitFinding(me, engagementId, a);
            await recordActivity(event, { actor: me, ...audit });
            return mcpToolText(result);
          }
          case "add_evidence": {
            const { findingId, ...a } = parseArgs(MCP_INPUTS.add_evidence, args);
            const { audit, ...result } = await addEvidence(me, findingId, a);
            await recordActivity(event, { actor: me, ...audit });
            return mcpToolText(result);
          }
          case "add_comment": {
            const { findingId, ...a } = parseArgs(MCP_INPUTS.add_comment, args);
            const { audit, ...result } = await addComment(me, findingId, a);
            await recordActivity(event, { actor: me, ...audit });
            return mcpToolText(result);
          }
          case "log_note": {
            const { engagementId, ...a } = parseArgs(MCP_INPUTS.log_note, args);
            const { audit, ...result } = await logNote(me, engagementId, a);
            await recordActivity(event, { actor: me, ...audit });
            return mcpToolText(result);
          }
          case "log_activity": {
            const { engagementId, ...a } = parseArgs(MCP_INPUTS.log_activity, args);
            const { audit, ...result } = await agentLogActivity(me, engagementId, a);
            if (audit) await recordActivity(event, { actor: me, ...audit });
            return mcpToolText(result);
          }
          case "import_scan": {
            const { engagementId, content, ...a } = parseArgs(MCP_INPUTS.import_scan, args);
            if (content === undefined) {
              // Said now rather than after the file was sent.
              await assertMayImport(me, engagementId);
              return mcpToolText(uploadPass(me, { ...a, engagementId }));
            }
            const { audit, ...result } = await importForAgent(event, me, engagementId, { ...a, content });
            await recordActivity(event, { actor: me, ...audit });
            return mcpToolText(result);
          }
          case "get_upload_address": {
            parseArgs(MCP_INPUTS.get_upload_address, args);
            assertMaySubmit(me);
            return mcpToolText(uploadPass(me));
          }
          case "report_to_inbox": {
            const { audit, ...result } = await reportToInbox(me, parseArgs(MCP_INPUTS.report_to_inbox, args));
            await recordActivity(event, { actor: me, ...audit });
            return mcpToolText(result);
          }
          case "list_my_reports": {
            const a = parseArgs(MCP_INPUTS.list_my_reports, args);
            return mcpToolText({ reports: await listReportsOf(me, a.state) });
          }
          case "list_my_requests": {
            const a = parseArgs(MCP_INPUTS.list_my_requests, args);
            return mcpToolText({ requests: await requestsOf(me, a.state) });
          }
        }
      } catch (e) {
        if (e instanceof McpProtocolError) throw e;
        return toolFailure(e);
      }
    },
  };

  const answer = await handleMcpPayload(parsed.payload, ctx);
  if (!answer) {
    setResponseStatus(event, 202);
    return "";
  }
  setResponseHeader(event, "Content-Type", "application/json");
  return answer;
});
