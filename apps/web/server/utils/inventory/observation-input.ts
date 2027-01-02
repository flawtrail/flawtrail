import { z } from "zod";

const code = z.string().regex(/^[a-z][a-z0-9_]{0,59}$/);
const line = (limit: number) => z.string().trim().min(1).max(limit).regex(/^[^\u0000-\u001f]+$/);
export const observationBatch = z.object({
  customer: line(200),
  items: z.array(z.object({
    externalId: line(300),
    key: line(160),
    kind: code,
    title: line(140),
    expected: line(360),
    observed: line(360),
    port: z.number().int().min(1).max(65535).optional(),
    transport: z.enum(["tcp", "udp", "sctp"]).optional(),
    status: z.enum(["open", "resolved", "recorded"]),
  }).strict().refine(v => !!v.port === !!v.transport)).min(1).max(200),
}).strict();

export const observationQuery = z.object({
  kind: code.optional().describe("For example undocumented_port, unavailable_service, source_added, source_changed or source_removed."),
  status: z.enum(["active", "open", "acknowledged", "resolved", "recorded", "all"]).default("active")
    .describe("Active includes open and acknowledged discrepancies. Recorded is informational change history."),
  source: line(120).optional().describe("Plugin id, for example netbox."),
  observationId: line(64).optional().describe("Include this observation's transition history, newest first."),
  page: z.number().int().min(1).max(100000).default(1),
  historyPage: z.number().int().min(1).max(100000).default(1),
});

export const reviewObservation = z.object({
  observationId: line(64),
  revision: z.number().int().positive(),
  action: z.enum(["acknowledge", "reopen"]),
}).strict();
