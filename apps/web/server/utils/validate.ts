import type { H3Event } from "h3";
import { isText, type TextIn } from "@flawtrail/i18n";
import { z } from "zod";

/** What a schema says when something is wrong, as the name of a text in locales/en/errors.json: `z.string().regex(PHONE, said("validation.phone"))`. */
export const said = (name: TextIn<"errors">): string => name;

function fail(error: z.ZodError): never {
  const issue = error.issues[0];
  const issues = error.issues.slice(0, 20);
  const message = issue?.message ?? "";
  if (isText(`errors.${message}`)) throw sayError(400, message as TextIn<"errors">, {}, { issues });
  const field = issue?.path.join(".") ?? "";
  // What zod says about a length is about code; anything else it says is for whoever sends the request.
  if (field && message.startsWith("Too ") && (issue?.code === "too_big" || issue?.code === "too_small") && issue.origin === "string") {
    if (issue.code === "too_big") throw sayError(400, "validation.tooLong", { field, count: Number(issue.maximum) }, { issues });
    throw sayError(400, Number(issue.minimum) > 1 ? "validation.tooShort" : "validation.empty", { field, count: Number(issue.minimum) }, { issues });
  }
  throw createError({ statusCode: 400, statusMessage: `${field && `${field}: `}${message || "Invalid request"}`.slice(0, 200), data: { issues } });
}

/** What the server is willing to hold in memory of one request (middleware/02.body-size.ts): room for the eight pictures the assistant takes at once. */
export const REQUEST_MAX = 45 * 1024 * 1024;

/** A link people can click: never javascript: or another scheme that does something else. */
export const webLink = z
  .string()
  .trim()
  .max(1000)
  .pipe(z.url({ protocol: /^https?$/, error: "Enter a full URL starting with https://" }));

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
