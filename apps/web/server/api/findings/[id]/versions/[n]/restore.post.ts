import { EMPTY_DOC, NARRATIVE_KEYS, type DocNode } from "@flawtrail/core";

// Put an earlier version back. The current state is kept as a version first,
// so restoring is itself undoable.
export default defineEventHandler(async (event) => {
  const id = param(event);
  const n = Number(param(event, "n"));
  const a = await requireFinding(event, id);
  if (!a.canEdit) deny("Only the engagement's testers can restore a version.");
  const v = await prisma.findingVersion.findUnique({ where: { findingId_number: { findingId: id, number: n } } });
  if (!v) notFound("That version");
  await collabRooms.flush(`finding:${id}`);
  await createFindingVersion(id, "manual", a.user.id);
  const s = v.snapshot as Record<string, unknown>;
  const pick = <T>(k: string, ok: (x: unknown) => boolean, fallback: T): T => (ok(s[k]) ? (s[k] as T) : fallback);
  const str = (x: unknown) => typeof x === "string";
  const arr = (x: unknown) => Array.isArray(x);
  const f = a.finding;
  const severity = pick("severity", str, f.severity);
  // The system comes back too, if it still exists and this person may link it.
  const [system] = str(s.systemId) && s.systemId !== f.systemId ? await visibleSystems(a.user, [s.systemId as string], a.engagement.engagement.customerId) : [];
  const systemId = s.systemId === null ? null : (system?.id ?? f.systemId);
  if (system) await prisma.engagementSystem.createMany({ data: [{ engagementId: f.engagementId, systemId: system.id }], skipDuplicates: true });
  await prisma.finding.update({
    where: { id },
    data: {
      title: pick("title", str, f.title),
      severity,
      ...(await deadlineAfter(f, severity)),
      systemId,
      cvssVector: pick("cvssVector", str, f.cvssVector),
      cvssScore: pick<number | null>("cvssScore", (x) => typeof x === "number" || x === null, f.cvssScore),
      cwe: pick("cwe", str, f.cwe),
      owasp: pick("owasp", str, f.owasp),
      affected: pick("affected", arr, f.affected),
      references: pick("references", arr, f.references),
      // Versions from before they were kept have none.
      ...(s.fields && typeof s.fields === "object" ? { fields: s.fields } : {}),
      lastEditedAt: new Date(),
      lastEditedById: a.user.id,
    },
  });
  for (const k of NARRATIVE_KEYS) await replaceFragment(`finding:${id}`, k, ((s[k] as DocNode | null) ?? EMPTY_DOC) as DocNode, a.user.id);
  await createFindingVersion(id, "restore", a.user.id);
  const about = { actor: a.user, entityType: "finding", entityId: id, engagementId: f.engagementId, findingId: id, systemId } as const;
  await recordActivity(event, { ...about, action: "restored_finding_version", metadata: { number: f.number, title: f.title, version: n } });
  // The same news as when somebody changes it by hand.
  if (severity !== f.severity) await recordActivity(event, { ...about, action: "changed_severity", metadata: { number: f.number, title: f.title, from: f.severity, to: severity } });
  return { ok: true };
});
