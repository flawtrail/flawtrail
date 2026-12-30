import { always, and } from "@flawtrail/db";
import { findingRef } from "@flawtrail/core";
import { z } from "zod";

const query = z.object({ q: z.string().trim().max(200).default("") });
const SHOWN = 12;

/** Findings of the same customer that this person may change: to link to the asset, or to put a screenshot on. */
export default defineEventHandler(async (event) => {
  const { user, asset } = await requireAsset(event, param(event));
  const { q } = queryValid(event, query);
  const where = await findingFilterWhere(user, findingFilterQuery.parse({ q: q || undefined }));
  if (!where) return { items: [] };
  const rows = await db.Finding.where(where).where((f) => f.engagement.some((e) => and(e.customerId.eq(asset.customerId), e.lock.eq("")))).orderBy((f) => f.updatedAt.desc()).limit(SHOWN * 3).include("engagement", (e) => always(e.select("code", "title"))).all();
  const items = [];
  for (const { engagement, ...f } of rows) {
    if (items.length === SHOWN) break;
    if ((await findingAccessFor(user, f))?.canEdit) items.push({ id: f.id, ref: f.number ? findingRef(f.number, engagement.code) : null, title: f.title, severity: f.severity, engagement: engagement.title });
  }
  return { items };
});
