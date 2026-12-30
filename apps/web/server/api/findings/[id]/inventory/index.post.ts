import { InventoryError, give, type Given } from "@flawtrail/db/inventory";
import { z } from "zod";
import { linkFinding, requireGiving } from "../../../../utils/inventory/findings";

const software = z.string().trim().max(200).default("");
const body = z.object({
  assets: z
    .array(
      z.object({
        id: z.string().max(64),
        hostname: z.string().trim().min(1).max(253).optional(),
        /** The system that the finding is about. */
        system: z.boolean().default(false),
        tags: z.array(z.string().max(60)).max(50).default([]),
        services: z.array(z.object({ port: z.number().int().min(1).max(65_535), transport: z.enum(["tcp", "udp", "sctp"]), product: software, version: software })).max(50).default([]),
      }),
    )
    .max(200)
    .default([]),
  /** New ones, by their address. */
  fresh: z.array(z.string().max(300)).max(200).default([]),
});

/** Sends what somebody chose. It counts at once where the settings say so or they may decide themselves, and waits otherwise. */
export default defineEventHandler(async (event) => {
  const id = param(event);
  const { user, finding, engagement, giving, assets, fresh } = await requireGiving(event, id);
  const b = await readValid(event, body);
  const given: Given[] = b.assets.flatMap((x) => {
    const said = assets.find((s) => s.asset.id === x.id);
    if (!said) throw sayError(404, "missing.asset");
    const tags = x.tags.filter((t) => finding.tags.includes(t));
    const values = { ...(x.hostname && { hostname: x.hostname }), ...(x.system && finding.systemId && { system: finding.systemId }), ...(tags.length && { tags }) };
    // A finding says something about the services it is linked to, and those it names.
    const services = x.services.filter((s) => said.services.some((k) => k.port === s.port && k.transport === s.transport) || (s.transport === "tcp" && said.ports.some((p) => p.port === s.port)));
    const [first, ...more] = services.map(({ port, transport, product, version }) => ({ port, transport, ...(product && { product }), ...(version && { version }) }));
    return [{ assetId: x.id, values, ...(first && { service: first }) }, ...more.map((service) => ({ assetId: x.id, values: {}, service }))];
  });
  const news = fresh.filter((n) => b.fresh.includes(n.value));
  const { review } = inventoryMay(user);
  const sent = await give(db, { from: "finding", giving, engagement: engagement.engagement, finding, byId: user.id, approved: review }, given, news).catch((e) => {
    throw e instanceof InventoryError ? createError({ statusCode: 400, statusMessage: e.message }) : e;
  });
  const { created, enriched, review: waiting } = sent.counts;
  if (created + enriched + waiting) await recordActivity(event, { actor: user, action: "sent_to_inventory", entityType: "finding", entityId: id, engagementId: finding.engagementId, findingId: id, systemId: finding.systemId, metadata: { title: finding.title, number: finding.number } });
  // The new ones are what this finding is about.
  for (const r of sent.results) {
    if (r.result === "created" && r.assetId) await linkFinding(event, user, finding, { id: r.assetId, key: r.what }, {});
  }
  return { changed: created + enriched, waiting, why: [...new Set(sent.results.flatMap((r) => r.why))].slice(0, 10), copied: sent.copied.length };
});
