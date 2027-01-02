import { IMPORT_LIMITS } from "@flawtrail/core/imports";
import { isZip } from "@flawtrail/core/unzip";
import { addScanAssets, orProblem, scanOffer } from "../../../../utils/inventory/scans";
import { chosenImporter, detectArchive, detectImporter, runPluginImport } from "../../../../utils/plugins/files";

// Upload a scanner export (multipart: file, optional tool and
// includeInformational). Each issue becomes a triage item for the team to
// accept, merge or dismiss; repeat issues merge by fingerprint. With `inventory`
// (and optionally `network`), its hosts also go to the customer's asset inventory.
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
  const said = (name: string) => parts?.find((p) => p.name === name)?.data.toString().trim() || undefined;
  const toolField = said("tool");
  const includeInformational = said("includeInformational") === "true";
  const withAssets = said("inventory") === "true";
  if (withAssets && !(await scanOffer(user, engagement.customerId))) throw sayError(403, "role");

  const data = Buffer.from(file.data);
  const scan = { engagementId: id, user, fileName: (file.filename ?? "scan").slice(0, 200), includeInformational };
  const builtIn = isImportTool(toolField) ? toolField : undefined;
  const findings = async () => {
    const zipped = isZip(data);
    const text = zipped ? "" : decodeScanText(data);
    const plugin = builtIn || engagement.pluginsExcluded ? null : await (toolField ? chosenImporter(toolField) : (zipped ? detectArchive(scan.fileName, data) : detectImporter(text, scan)).catch(importHttpError));
    if (toolField && !builtIn && !plugin) throw createError({ statusCode: 400, statusMessage: "Unknown scanner." });
    if (zipped && !plugin?.importer.archive) throw createError({ statusCode: 400, statusMessage: toolField ? "This is a ZIP file. Unpack it and choose the scan file." : "Flawtrail doesn't recognise this ZIP file. Unpack it and choose the scan file, or choose the scanner yourself." });
    const outcome = await (plugin ? runPluginImport(plugin, { ...scan, data, event }) : runImport({ ...scan, text, tool: builtIn })).catch(importHttpError);
    const { audit, ...result } = outcome;
    if (audit) await recordActivity(event, { actor: user, ...audit });
    return result;
  };
  if (!withAssets) return findings();
  // An Nmap file without a script's result has no finding, and still says a lot about hosts.
  const nothing = { batchId: null, tool: "", toolLabel: "", created: 0, updated: 0, unchanged: 0, skipped: 0, warnings: [] };
  const result = { ...nothing, ...(await orProblem(findings)) };
  const inventory = await orProblem(() => addScanAssets(event, user, { engagementId: id, customerId: engagement.customerId, network: said("network")?.slice(0, 120), format: builtIn, fileName: scan.fileName, file: data }));
  return { ...result, inventory };
});
