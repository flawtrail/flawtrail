import { CLEAN_UP_KEYS, CLEAN_UP_MONTHS_MAX, type CleanUp } from "@flawtrail/core";
import { z } from "zod";

// What somebody can say about deleting after a time. It is part of the schemas of the
// settings and of customers, so nothing here may need another of these files.

/** The time after which things are deleted, for the organisation or, with its own `null`, for one customer. */
export const cleanUpBody = <Own extends boolean>(own: Own) => {
  const months = z.number().int().min(0).max(CLEAN_UP_MONTHS_MAX);
  return {
    cleanUpMonths: (own ? months.nullable() : months).optional() as z.ZodOptional<Own extends true ? z.ZodNullable<z.ZodNumber> : z.ZodNumber>,
    cleanUpWhat: z.array(z.enum(CLEAN_UP_KEYS as [CleanUp, ...CleanUp[]])).max(CLEAN_UP_KEYS.length).optional(),
  };
};
/** A time without anything to delete, or the other way round, would look as if it were on. */
export function assertCleanUp(b: { cleanUpMonths?: number | null; cleanUpWhat?: string[] }, before: { cleanUpMonths: number | null; cleanUpWhat: string[] }): void {
  const months = b.cleanUpMonths === undefined ? before.cleanUpMonths : b.cleanUpMonths;
  if (months && !(b.cleanUpWhat ?? before.cleanUpWhat).length) throw createError({ statusCode: 400, statusMessage: "Choose what to delete after that time." });
}
