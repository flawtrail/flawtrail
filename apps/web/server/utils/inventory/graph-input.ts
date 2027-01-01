import { z } from "zod";

export const graphQuery = z.object({
  direction: z.enum(["both", "outgoing", "incoming"]).default("both").describe("Choose outgoing dependencies or incoming dependents to follow only asset links."),
  hops: z.number().int().min(1).max(2).default(2),
  view: z.enum(["all", "links", "services", "certificates", "findings", "routes", "shared"]).default("all"),
  page: z.number().int().min(1).max(100000).default(1),
  serviceId: z.string().min(1).max(64).optional().describe("For routes, use the serviceId returned on a service or API node."),
  certificateId: z.string().min(1).max(64).optional().describe("For shared, use a certificateId returned on this asset."),
  at: z.iso.date().optional().describe("Retained asset links, services and TLS associations at the end of this UTC day. Excludes current-only details."),
});
