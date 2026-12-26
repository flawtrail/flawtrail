import { z } from "zod";
import { SEVERITIES, type Severity } from "./severity";

// Apart from finding.ts, which every page of the app uses: there it would bring
// the whole checking library along.

export const slaDaysSchema = z.object(
  Object.fromEntries(SEVERITIES.map((s) => [s, z.number().int().min(1).max(3650).nullable()])) as Record<Severity, z.ZodNullable<z.ZodNumber>>,
);
