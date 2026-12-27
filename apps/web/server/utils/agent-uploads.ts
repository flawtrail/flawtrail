import { IMPORT_LIMITS } from "@flawtrail/core/imports";
import { ASSET_LIMITS } from "@flawtrail/db";
import type { H3Event } from "h3";
import { z } from "zod";
import type { AgentAudit } from "./agent";
import { agentImportSchema } from "./agent-tools";
import type { SessionUser } from "./auth";

// Files from agents. A model would have to write out a picture or a scanner's
// export letter by letter, so it gets a pass instead, and the computer it runs
// on sends the file: curl --upload-file shot.png. A pass is signed, works for ten
// minutes and only here, and says which token or connection asked for it. That
// is looked up again when the file comes, so a pass ends with it.

const MINUTES = 10;
const PREFIX = "agent-upload:";

const passSchema = z.object({
  tokenId: z.string(),
  /** An export that is imported when it comes. Otherwise a picture or PDF, kept until the agent attaches it. */
  scan: agentImportSchema.omit({ content: true }).extend({ engagementId: z.string() }).optional(),
});
type Pass = z.infer<typeof passSchema>;

/** How this agent sends a file. */
export function uploadPass(agent: SessionUser, scan?: Pass["scan"]) {
  const pass = signToken(PREFIX + JSON.stringify({ tokenId: agent.tokenId!, scan } satisfies Pass), MINUTES * 60_000);
  const address = `${requireOrigin()}/api/uploads`;
  return { address, method: "PUT", header: `Authorization: Bearer ${pass}`, command: `curl --upload-file "<file>" -H "Authorization: Bearer ${pass}" ${address}`, worksForMinutes: MINUTES };
}

async function readPass(event: H3Event): Promise<{ agent: SessionUser; scan: Pass["scan"] }> {
  const signed = verifyToken(/^Bearer\s+(\S+)$/i.exec(getHeader(event, "authorization") ?? "")?.[1]);
  const pass = signed?.startsWith(PREFIX) ? passSchema.parse(JSON.parse(signed.slice(PREFIX.length))) : null;
  const agent = pass && (await callerAgain(pass.tokenId));
  if (!agent) throw createError({ statusCode: 401, statusMessage: "This address needs a pass from get_upload_address, and one works for ten minutes. Ask for a new one." });
  return { agent, scan: pass.scan };
}

/** Takes the file an agent has a pass for: imports it, or keeps it as evidence. */
export async function receiveUpload(event: H3Event) {
  const { agent, scan } = await readPass(event);
  assertAgentMay(agent, scan ? "imports" : "findings");
  await throttle(event, `upload:${agent.id}`, { limit: 100, windowMs: MINUTES * 60_000, lockMs: 60_000 });
  const max = scan ? IMPORT_LIMITS.maxChars : ASSET_LIMITS.evidence;
  if (Number(getHeader(event, "content-length") ?? 0) > max) throw createError({ statusCode: 413, statusMessage: `That file is too large (max ${max / 1024 / 1024} MB).` });
  const file = await readRawBody(event, false);
  if (!file?.length) throw createError({ statusCode: 400, statusMessage: "Send the file as the body of the request." });

  if (scan) {
    const { engagementId, ...about } = scan;
    return { agent, ...(await importForAgent(event, agent, engagementId, { ...about, content: file.toString("utf8") })) };
  }
  const asset = await storeAsset(file, { kind: "evidence", userId: agent.id });
  const kind = asset.mime.startsWith("image/") ? "image" : "file";
  return {
    agent,
    fileId: asset.id,
    kind,
    width: asset.width,
    height: asset.height,
    message: `Nobody sees it yet. Put it in the evidence of submit_finding, add_evidence or report_to_inbox: {"kind": "${kind}", "fileId": "${asset.id}", "fileName": "…", "caption": "…"}.`,
    audit: { action: "uploaded_asset", entityType: "asset", entityId: asset.id, metadata: { kind: "evidence", size: asset.size } } satisfies AgentAudit,
  };
}

/** Imports an export, however it came. */
export async function importForAgent(event: H3Event, agent: SessionUser, engagementId: string, body: z.infer<typeof agentImportSchema>) {
  await throttle(event, `import:${agent.id}`, { limit: 20, windowMs: 10 * 60_000, lockMs: 60_000 });
  return agentImport(agent, engagementId, body).catch(importHttpError);
}
