import { RELATIONS } from "@flawtrail/core/inventory";
import { z } from "zod";

const id = z.string().trim().min(1).max(100);
export const relationNote = z.string().trim().max(1000).optional();
export const relationshipQuery = z.object({
  direction: z.enum(["both", "incoming", "outgoing"]).default("both"),
  status: z.enum(["active", "ended", "all"]).default("active"),
  relationshipId: id.optional().describe("Return this link and its retained history, including ended links."),
  q: z.string().trim().max(200).optional(),
  page: z.number().int().min(1).max(100000).default(1),
});
export const changeRelationship = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), from: id, to: id, kind: z.enum(RELATIONS), note: relationNote }),
  z.object({ action: z.literal("edit"), relationshipId: id, version: id, note: z.string().trim().max(1000) }),
  z.object({ action: z.literal("end"), relationshipId: id, version: id }),
]);
