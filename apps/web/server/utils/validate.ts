import type { H3Event } from "h3";
import { z } from "zod";

function fail(error: z.ZodError): never {
  const issue = error.issues[0];
  const where = issue?.path?.length ? `${issue.path.join(".")}: ` : "";
  throw createError({ statusCode: 400, statusMessage: `${where}${issue?.message ?? "Invalid request"}`.slice(0, 200), data: { issues: error.issues.slice(0, 20) } });
}

/** A link people can click: never javascript: or another scheme that does something else. */
export const webLink = z
  .string()
  .trim()
  .max(1000)
  .pipe(z.url({ protocol: /^https?$/, error: "Use a full link that starts with https://" }));

export async function readValid<T extends z.ZodType>(event: H3Event, schema: T): Promise<z.infer<T>> {
  const body = await readBody(event).catch(() => undefined);
  const r = schema.safeParse(body ?? {});
  if (!r.success) fail(r.error);
  return r.data;
}

export function queryValid<T extends z.ZodType>(event: H3Event, schema: T): z.infer<T> {
  const r = schema.safeParse(getQuery(event));
  if (!r.success) fail(r.error);
  return r.data;
}

/** The same values, in any order. */
export const sameSet = (a: string[], b: string[]) => a.length === b.length && new Set([...a, ...b]).size === a.length;

export function param(event: H3Event, name = "id"): string {
  const v = getRouterParam(event, name);
  if (!v || v.length > 64) throw createError({ statusCode: 400, statusMessage: `Missing ${name}` });
  return v;
}

export function notFound(what = "That item"): never {
  throw createError({ statusCode: 404, statusMessage: `${what} doesn't exist or was deleted.` });
}
