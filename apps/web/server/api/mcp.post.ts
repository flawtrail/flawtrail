import type { H3Error } from "h3";
import type { z } from "zod";
import { cancelRequest, requestsOf } from "../utils/plugins/requests";
import { describeTool, toolsFor, useTool } from "../utils/plugins/tools";

// MCP server for AI pentest agents (Streamable HTTP, stateless, JSON
// responses). Somebody lets an app in by signing in (utils/connections.ts), or
// it brings an agent's API token: Authorization: Bearer sk_…. The tools mirror
// /api/v1: read the engagement, submit findings to triage and correct them there,
// attach evidence, log work, import scans, report what has no engagement yet to the shared inbox,
// make engagements and report themes, and look up and add to the asset inventory. What a caller may not do isn't in its list of tools.
// Plugins add tools of their own (utils/plugins/tools.ts).

const MAX_BODY = 30 * 1024 * 1024;
/** So many characters of a theme's files at once; of a larger one the caller chooses. */
const THEME_READ_MAX = 80_000;

function parseArgs<T extends z.ZodType>(schema: T, args: Record<string, unknown>): z.infer<T> {
  const r = schema.safeParse(args);
  if (!r.success) throw new AgentInputError(agentZodMessage(r.error));
  return r.data;
}

/** A thrown error as the text an agent can act on. */
function toolFailure(e: unknown): McpToolResult {
  if (e instanceof AgentInputError) return mcpToolError(e.message);
  const h = e as Partial<H3Error> | null;
  if (h && typeof h === "object" && typeof h.statusCode === "number" && h.statusCode < 500) {
    // When somebody else was faster: what it says now, to go on from. When files were wrong: everything that is.
    const { now, issues } = (h.data ?? {}) as { now?: object; issues?: object[] };
    const more = now ?? (issues && issues.length > 1 ? { issues } : null);
    return mcpToolError(`${h.statusMessage || h.message || "Refused."}${more ? `\n\n${JSON.stringify(more, null, 2)}` : ""}`);
  }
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
      const mine = MCP_TOOLS.filter(({ name }) => (name === "list_my_requests" || name === "cancel_request" ? asks : agentMayUse(me, name)));
      return [...mine, ...added.map((t) => mcpPluginTool(describeTool(t)))];
    },
    async callTool(name, args) {
      try {
        if (!isMcpTool(name)) {
          const used = await useTool(event, me, name, args);
          if (!used) throw unknownTool(name);
          return used.level === "ask" ? mcpToolText(used.request) : mcpPluginText(used.from, used.answer);
        }
        const [need, ...or] = toolNeeds(name) ?? [];
        if (need) assertAgentMay(me, need, ...or);
        switch (name) {
          case "list_engagements": {
            const a = parseArgs(MCP_INPUTS.list_engagements, args);
            return mcpToolText({ engagements: await listEngagementsFor(me, a.includeClosed) });
          }
          case "create_engagement": {
            const a = parseArgs(MCP_INPUTS.create_engagement, args);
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
          case "list_changes": {
            const { engagementId, findingId, ...a } = parseArgs(MCP_INPUTS.list_changes, args);
            return mcpToolText(await agentListChanges(me, findingId ? { findingId } : { engagementId: engagementId! }, a));
          }
          case "read_evidence": {
            const { evidenceId, ...a } = parseArgs(MCP_INPUTS.read_evidence, args);
            const { audit, ...result } = await readEvidence(me, evidenceId, a);
            await recordFetch(event, me, audit);
            return mcpEvidence(result);
          }
          case "update_evidence": {
            const { evidenceId, ...a } = parseArgs(MCP_INPUTS.update_evidence, args);
            const { audit, ...result } = await updateEvidence(me, evidenceId, a);
            await recordActivity(event, { actor: me, ...audit });
            return mcpToolText(result);
          }
          case "remove_evidence": {
            const { audit, ...result } = await removeOwnEvidence(me, parseArgs(MCP_INPUTS.remove_evidence, args).evidenceId);
            await recordActivity(event, { actor: me, ...audit });
            return mcpToolText(result);
          }
          case "submit_finding": {
            const { engagementId, ...a } = parseArgs(MCP_INPUTS.submit_finding, args);
            const { audit, ...result } = await submitFinding(me, engagementId, a);
            await recordActivity(event, { actor: me, ...audit });
            const reminder = await logReminder(me, engagementId);
            return mcpToolText({ ...result, ...(reminder && { reminder }) });
          }
          case "update_finding": {
            const { findingId, ...a } = parseArgs(MCP_INPUTS.update_finding, args);
            const { audit, ...result } = await updateFinding(me, findingId, a);
            if (audit) await recordActivity(event, { actor: me, ...audit });
            return mcpToolText(result);
          }
          case "get_report": {
            const a = parseArgs(MCP_INPUTS.get_report, args);
            const { audit, ...result } = await agentReadReport(me, a.engagementId, a.sectionId);
            await recordFetch(event, me, audit);
            return mcpToolText(result);
          }
          case "write_report_section": {
            const { sectionId, ...a } = parseArgs(MCP_INPUTS.write_report_section, args);
            const { audit, ...result } = await writeSection(me, sectionId, a);
            if (audit) await recordActivity(event, { actor: me, ...audit });
            return mcpToolText(result);
          }
          case "add_report_section": {
            const { engagementId, ...a } = parseArgs(MCP_INPUTS.add_report_section, args);
            const { audit, ...result } = await addSection(me, engagementId, a);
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
          case "add_lead": {
            const { engagementId, ...a } = parseArgs(MCP_INPUTS.add_lead, args);
            const { audit, ...result } = await agentAddLead(me, engagementId, a);
            await recordActivity(event, { actor: me, ...audit });
            return mcpToolText(result);
          }
          case "list_leads": {
            const a = parseArgs(MCP_INPUTS.list_leads, args);
            return mcpToolText({ leads: await agentListLeads(me, a.engagementId, a.done) });
          }
          case "update_lead": {
            const { leadId, ...a } = parseArgs(MCP_INPUTS.update_lead, args);
            const { audit, ...result } = await agentChangeLead(me, leadId, a);
            await recordActivity(event, { actor: me, ...audit });
            return mcpToolText(result);
          }
          case "import_scan": {
            const { engagementId, content, ...a } = parseArgs(MCP_INPUTS.import_scan, args);
            if (content === undefined) {
              // Said now rather than after the file was sent.
              await agentEngagement(me, engagementId, "imports");
              return mcpToolText(uploadPass(me, { scan: { ...a, engagementId } }));
            }
            const { audit, ...result } = await importForAgent(event, me, engagementId, { ...a, content });
            if (audit) await recordActivity(event, { actor: me, ...audit });
            return mcpToolText(result);
          }
          case "get_upload_address": {
            return mcpToolText(uploadPassFor(me, parseArgs(MCP_INPUTS.get_upload_address, args).for));
          }
          case "report_to_inbox": {
            const { audit, ...result } = await reportToInbox(me, parseArgs(MCP_INPUTS.report_to_inbox, args));
            await recordActivity(event, { actor: me, ...audit });
            return mcpToolText(result);
          }
          case "update_inbox_report": {
            const { reportId, ...a } = parseArgs(MCP_INPUTS.update_inbox_report, args);
            const { audit, ...result } = await updateInboxReport(me, reportId, a);
            if (audit) await recordActivity(event, { actor: me, ...audit });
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
          case "cancel_request": {
            const a = parseArgs(MCP_INPUTS.cancel_request, args);
            return mcpToolText(await cancelRequest(event, me, a.requestId, a.reason));
          }
          case "list_themes": {
            parseArgs(MCP_INPUTS.list_themes, args);
            return mcpToolText({ themes: await listThemesFor(me) });
          }
          case "read_theme": {
            const { themeId, files, reference, component } = parseArgs(MCP_INPUTS.read_theme, args);
            return mcpToolText(themeId ? await agentReadTheme(me, themeId, files, THEME_READ_MAX) : agentThemeReference(me, { topic: reference, component }));
          }
          case "write_theme": {
            const { themeId, revision, from, ...a } = parseArgs(MCP_INPUTS.write_theme, args);
            const { audit, ...result } = themeId ? await agentWriteTheme(me, themeId, { ...a, revision: revision!, replace: false }) : await agentCreateTheme(me, { ...a, from });
            if (audit) await recordActivity(event, { actor: me, ...audit });
            return mcpToolText(result);
          }
          case "preview_theme": {
            const { themeId, ...a } = parseArgs(MCP_INPUTS.preview_theme, args);
            return mcpEvidence(await agentPreviewTheme(me, themeId, a));
          }
          case "check_theme": {
            return mcpToolText(await agentCheckTheme(me, { ...parseArgs(MCP_INPUTS.check_theme, args), replace: false }));
          }
          case "list_inventories": {
            parseArgs(MCP_INPUTS.list_inventories, args);
            return mcpToolText(await agentListInventories(me));
          }
          case "search_assets": {
            return mcpToolText(await agentSearchAssets(me, parseArgs(MCP_INPUTS.search_assets, args)));
          }
          case "get_api_schema_history":
            return mcpToolText(await agentApiDocuments(me, parseArgs(MCP_INPUTS.get_api_schema_history, args)));
          case "get_api_schema_diff":
            return mcpToolText(await agentCompareApis(me, parseArgs(MCP_INPUTS.get_api_schema_diff, args)));
          case "report_api_schema": {
            const { audit, ...result } = await agentSaveApi(event, me, parseArgs(MCP_INPUTS.report_api_schema, args));
            if (audit) await recordActivity(event, audit);
            return mcpToolText(result);
          }
          case "get_route_schema_diff": {
            return mcpToolText(await agentSchemaDiff(me, parseArgs(MCP_INPUTS.get_route_schema_diff, args)));
          }
          case "get_route_history": {
            return mcpToolText(await agentRouteHistory(me, parseArgs(MCP_INPUTS.get_route_history, args)));
          }
          case "list_inventory_observations":
            return mcpToolText(await agentObservations(me, parseArgs(MCP_INPUTS.list_inventory_observations, args)));
          case "get_asset_observations":
            return mcpToolText(await agentObservations(me, parseArgs(MCP_INPUTS.get_asset_observations, args)));
          case "list_asset_relationships":
            return mcpToolText(await agentRelationships(me, parseArgs(MCP_INPUTS.list_asset_relationships, args)));
          case "add_asset_relationship":
          case "remove_asset_relationship": {
            const input = name === "add_asset_relationship" ? parseArgs(MCP_INPUTS.add_asset_relationship, args) : parseArgs(MCP_INPUTS.remove_asset_relationship, args);
            const { audit, ...result } = await agentChangeRelationship(event, me, input);
            if (audit) await recordActivity(event, audit);
            return mcpToolText(result);
          }
          case "get_asset_graph":
            return mcpToolText(await agentAssetGraph(me, parseArgs(MCP_INPUTS.get_asset_graph, args)));
          case "get_asset": {
            return mcpToolText(await agentReadAsset(me, parseArgs(MCP_INPUTS.get_asset, args)));
          }
          case "import_inventory_scan": {
            return mcpToolText(uploadPass(me, { hosts: await agentFilePlace(me, parseArgs(MCP_INPUTS.import_inventory_scan, args)) }));
          }
          case "add_asset_screenshot": {
            return mcpToolText(uploadPass(me, { screenshot: await agentPicturePlace(me, parseArgs(MCP_INPUTS.add_asset_screenshot, args)) }));
          }
          case "report_assets": {
            const a = parseArgs(MCP_INPUTS.report_assets, args);
            const { audit, ...result } = await receiveAssets(event, me, reportOfTool(a), a);
            if (audit) await recordActivity(event, { actor: me, ...audit });
            return mcpToolText(result);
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
