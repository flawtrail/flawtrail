import { IMPORT_LIMITS } from "@flawtrail/core/imports";
import { ASSET_LIMITS } from "@flawtrail/db";
import { assetType, holdsMoreThanADrawing } from "@flawtrail/plugin-kit/theme";
import type { H3Event } from "h3";
import { z } from "zod";
import type { AgentAudit } from "./agent";
import { agentImportSchema, type agentUploadSchema } from "./agent-tools";
import type { SessionUser } from "./auth";
import { agentFileSchema, agentPictureAbout } from "./agent-inventory-schemas";

// Files from agents. A model would have to write out a picture or a scanner's
// export letter by letter, so it gets a pass instead, and the computer it runs
// on sends the file: curl --upload-file shot.png. The address ends with a slash, so
// curl puts the name of the file after it. A pass is signed, works for ten
// minutes and only here, and says which token or connection asked for it. That
// is looked up again when the file comes, so a pass ends with it.

const MINUTES = 10;
const PREFIX = "agent-upload:";

const passSchema = z.object({
  tokenId: z.string(),
  /** An export that is imported when it comes. Otherwise a file, kept as evidence until the agent attaches it. */
  scan: agentImportSchema.omit({ content: true }).extend({ engagementId: z.string() }).optional(),
  /** Or a picture or font for a report theme. */
  theme: z.literal(true).optional(),
  /** Or a screenshot of an asset. */
  screenshot: agentPictureAbout.extend({ assetId: z.string() }).optional(),
  /** Or a scanner's file for the asset inventory. */
  hosts: agentFileSchema.optional(),
});
type Pass = z.infer<typeof passSchema>;

/** How this agent sends a file for this use. */
export function uploadPassFor(agent: SessionUser, use: z.infer<typeof agentUploadSchema>["for"]) {
  assertAgentMay(agent, use === "theme" ? "themes" : "findings");
  return uploadPass(agent, use === "theme" ? { theme: true } : {});
}

export function uploadPass(agent: SessionUser, use: Omit<Pass, "tokenId">) {
  const pass = signToken(PREFIX + JSON.stringify({ tokenId: agent.tokenId!, ...use } satisfies Pass), MINUTES * 60_000);
  const address = `${requireOrigin()}/api/uploads/`;
  return { address, method: "PUT", header: `Authorization: Bearer ${pass}`, command: `curl --upload-file "<file>" -H "Authorization: Bearer ${pass}" ${address}`, worksForMinutes: MINUTES };
}

async function readPass(event: H3Event): Promise<Omit<Pass, "tokenId"> & { agent: SessionUser }> {
  const signed = verifyToken(/^Bearer\s+(\S+)$/i.exec(getHeader(event, "authorization") ?? "")?.[1]);
  const pass = signed?.startsWith(PREFIX) ? passSchema.parse(JSON.parse(signed.slice(PREFIX.length))) : null;
  const agent = pass && (await callerAgain(pass.tokenId));
  if (!agent) throw createError({ statusCode: 401, statusMessage: "This address needs a pass from get_upload_address, and one works for ten minutes. Ask for a new one." });
  return { agent, scan: pass.scan, theme: pass.theme, screenshot: pass.screenshot, hosts: pass.hosts };
}

const fileName = (name: string) => name.replace(/^.*[\\/]/, "").replace(/\p{Cc}/gu, "").slice(-200);

/** Takes the file an agent has a pass for: imports it, or keeps it as evidence, for a theme or with an asset. `name`: from the end of the address. */
export async function receiveUpload(event: H3Event, name = "") {
  const { agent, scan, theme, screenshot, hosts } = await readPass(event);
  // Packed or not, and with limits of its own.
  if (hosts) return { agent, ...(await receiveInventoryFile(event, agent, fileName(name) || "scan", hosts)) };
  assertAgentMay(agent, scan ? "imports" : theme ? "themes" : screenshot ? "inventory" : "findings");
  await throttle(event, `upload:${agent.id}`, { limit: 100, windowMs: MINUTES * 60_000, lockMs: 60_000 });
  const max = scan ? IMPORT_LIMITS.maxChars : ASSET_LIMITS.evidence;
  if (Number(getHeader(event, "content-length") ?? 0) > max) throw createError({ statusCode: 413, statusMessage: `That file is too large (max ${max / 1024 / 1024} MB).` });
  const file = await readRawBody(event, false);
  if (!file?.length) throw createError({ statusCode: 400, statusMessage: "Send the file as the body of the request." });

  if (scan) {
    const { engagementId, ...about } = scan;
    return { agent, ...(await importForAgent(event, agent, engagementId, { ...about, content: file.toString("utf8") })) };
  }
  if (theme) return { agent, ...(await receiveForTheme(agent, file, name)) };
  if (screenshot) {
    const { assetId, ...about } = screenshot;
    return { agent, ...(await addAssetPicture(agent, assetId, file, name, about)) };
  }
  const originalName = fileName(name);
  const asset = await storeAsset(file, { kind: "evidence", originalName, userId: agent.id }).catch((e) => {
    if (!name && e.statusCode === 415) throw createError({ statusCode: 415, statusMessage: `That isn't a picture or a PDF, so its name has to come along. Send it to ${requireOrigin()}/api/uploads/ followed by the name, such as poc.html.` });
    throw e;
  });
  const kind = asset.mime.startsWith("image/") ? "image" : "file";
  return {
    agent,
    fileId: asset.id,
    kind,
    width: asset.width,
    height: asset.height,
    message: `Nobody sees it yet. Put it in the evidence of submit_finding, add_evidence or report_to_inbox: {"kind": "${kind}", "fileId": "${asset.id}", ${asset.originalName ? "" : '"fileName": "…", '}"caption": "…"}.`,
    audit: { action: "uploaded_asset", entityType: "asset", entityId: asset.id, metadata: { kind: "evidence", size: asset.size } } satisfies AgentAudit,
  };
}

/** A picture or font for a theme. Whoever looks at a report sees it, so it isn't evidence, and a drawing is only a drawing. */
async function receiveForTheme(agent: SessionUser, file: Buffer, name: string) {
  const type = assetType(file);
  if (!type) throw createError({ statusCode: 415, statusMessage: "A theme takes pictures (SVG, PNG, JPEG, WebP, GIF) and fonts (WOFF2, WOFF, TTF, OTF)." });
  if (type === "image/svg+xml" && holdsMoreThanADrawing(file)) throw createError({ statusCode: 415, statusMessage: "That SVG holds more than a drawing: a script or something like it. Send one without." });
  const kind = type.startsWith("font/") ? "font" : "image";
  const asset = await storeAsset(file, { kind, originalName: fileName(name), userId: agent.id });
  return {
    fileId: asset.id,
    kind,
    width: asset.width,
    height: asset.height,
    message: `No theme uses it yet. Give it an id in assets and use that in a value, in one call: ${kind === "font" ? `{"assets": [{"id": "body-400", "fileId": "${asset.id}"}], "values": {"fonts.custom": [{"family": "…", "weight": "400", "style": "normal", "assetId": "body-400"}], "fonts.body": "…"}}. fonts.custom is the whole list, so keep what is in it` : `{"assets": [{"id": "cover", "fileId": "${asset.id}"}], "values": {"cover.image": {"assetId": "cover"}}}`}.`,
    audit: { action: "uploaded_asset", entityType: "asset", entityId: asset.id, metadata: { kind, size: asset.size } } satisfies AgentAudit,
  };
}

/** Imports an export, however it came. */
export async function importForAgent(event: H3Event, agent: SessionUser, engagementId: string, body: z.infer<typeof agentImportSchema>) {
  await throttle(event, `import:${agent.id}`, { limit: 20, windowMs: 10 * 60_000, lockMs: 60_000 });
  return agentImport(agent, engagementId, body).catch(importHttpError);
}
