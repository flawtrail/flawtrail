import { IMPORT_LIMITS } from "@flawtrail/core/imports";
import { isZip } from "@flawtrail/core/unzip";
import { chosenImporter, detectArchive, detectImporter, runPluginImport } from "../../../../utils/plugins/files";

// Upload a scanner export (multipart: file, optional tool and
// includeInformational). Each issue becomes a triage item for the team to
// accept, merge or dismiss; repeat issues merge by fingerprint.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const { user, engagement } = await requireEngagement(event, id, "write");
  if (!can(user, "imports.run")) throw createError({ statusCode: 403, statusMessage: "Your role doesn't allow importing scans." });
  await throttle(event, `import:${user.id}`, { limit: 20, windowMs: 10 * 60_000, lockMs: 60_000 });
  const declared = Number(getHeader(event, "content-length") ?? 0);
  if (declared > IMPORT_LIMITS.maxChars + 1024 * 1024) throw createError({ statusCode: 413, statusMessage: "The file is larger than 25 MB. Split the scan or export fewer issues." });

  const parts = await readMultipartFormData(event);
  const file = parts?.find((p) => p.name === "file" && p.data?.length);
  if (!file) throw createError({ statusCode: 400, statusMessage: "Choose a scan export to import." });
  if (file.data.length > IMPORT_LIMITS.maxChars) throw createError({ statusCode: 413, statusMessage: "The file is larger than 25 MB. Split the scan or export fewer issues." });
  const toolField = parts?.find((p) => p.name === "tool")?.data.toString().trim() || undefined;
  const includeInformational = parts?.find((p) => p.name === "includeInformational")?.data.toString() === "true";

  const data = Buffer.from(file.data);
  const scan = { engagementId: id, user, fileName: (file.filename ?? "scan").slice(0, 200), includeInformational };
  const zipped = isZip(data);
  const text = zipped ? "" : decodeScanText(data);
  const builtIn = isImportTool(toolField) ? toolField : undefined;
  const plugin = builtIn || engagement.pluginsExcluded ? null : await (toolField ? chosenImporter(toolField) : (zipped ? detectArchive(scan.fileName, data) : detectImporter(text, scan)).catch(importHttpError));
  if (toolField && !builtIn && !plugin) throw createError({ statusCode: 400, statusMessage: "Unknown scanner." });
  if (zipped && !plugin?.importer.archive) throw createError({ statusCode: 400, statusMessage: toolField ? "That is a ZIP. Unpack it and choose the scan that is in it." : "Flawtrail doesn't know what is in this ZIP. Unpack it and choose the scan that is in it, or choose the scanner yourself." });
  const outcome = await (plugin ? runPluginImport(plugin, { ...scan, data, event }) : runImport({ ...scan, text, tool: builtIn })).catch(importHttpError);
  await recordActivity(event, { actor: user, ...outcome.audit });
  const { audit: _audit, ...result } = outcome;
  return result;
});
