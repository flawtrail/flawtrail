import { z } from "zod";
import { assetsLike, requireLinking } from "../../../../utils/inventory/findings";

const query = z.object({ q: z.string().trim().max(200).default("") });

/** Assets of this customer to choose from. Before anything is typed: those that the finding names under Affected. */
export default defineEventHandler(async (event) => {
  const { finding, customerId, user } = await requireLinking(event, param(event));
  const { q } = queryValid(event, query);
  const rows = await assetsLike(user, customerId, q, finding.affected);
  return { items: rows.map((a) => ({ id: a.id, type: a.type, key: a.key, name: a.name, hostname: a.hostname, services: a.services.map((s) => ({ id: s.id, port: s.port, transport: s.transport, name: s.name })) })) };
});
