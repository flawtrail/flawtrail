import type { H3Event } from "h3";
import { SOURCE, text, type TextIn } from "@flawtrail/i18n";

// What the server says to people. It answers with the name of the text, and the page
// shows it in the language of whoever looks (composables/useApi.ts). The sentence that
// goes along is English: for scripts and agents, and for logs.

type Values = Record<string, string | number>;
export type SaidError = { say: { key: `errors.${TextIn<"errors">}`; values?: Values } };

/** An error with a text from locales/en/errors.json. `more` goes along with it, for the page. */
export function sayError(statusCode: number, name: TextIn<"errors">, values?: Values, more?: object) {
  const key = `errors.${name}` as const;
  return createError({ statusCode, statusMessage: text(SOURCE, key, values), data: { ...more, say: { key, values } } satisfies SaidError });
}

/** An error's sentence in the language of this request, for what is written on the server itself. */
export async function saidIn(event: H3Event, e: unknown): Promise<string | undefined> {
  const { data, statusMessage } = e as { data?: Partial<SaidError>; statusMessage?: string };
  return data?.say ? text(await languageOf(event), data.say.key, data.say.values) : statusMessage;
}
