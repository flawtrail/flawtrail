import { MAX_PACKAGE_BYTES } from "@flawtrail/plugin-kit/package";
import { z } from "zod";

const offered = { id: z.string().max(40), sha256: z.string().regex(/^[0-9a-f]{64}$/) };
/** Which plugin someone chose: one that is offered, or the text of a file. */
export const choiceSchema = z.discriminatedUnion("source", [
  z.object({ source: z.enum(["bundled", "catalog", "folder"]), ...offered }),
  z.object({ source: z.literal("repository"), repository: z.string().max(64), ...offered }),
  z.object({ source: z.literal("file"), file: z.string().min(1).max(MAX_PACKAGE_BYTES) }),
]);
export const approvalSchema = z.object({ permissions: z.array(z.string().max(60)).max(40), hosts: z.array(z.string().max(300)).max(40), tools: z.array(z.string().max(60)).max(40).default([]) });
