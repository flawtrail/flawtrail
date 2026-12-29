import { hasTexts, type TextKey, type Values } from "@flawtrail/i18n";
import { toast } from "@flawtrail/ui";

/** The message an API error carries, for showing to people: in their language when the server says which text it is (server/utils/say.ts), and in English until then. */
export function errorMessage(e: unknown, fallback = $t("app.common.wentWrong")): string {
  const err = e as { data?: { statusMessage?: string; message?: string; data?: { say?: { key: TextKey; values?: Values } } }; statusMessage?: string; message?: string };
  const say = err?.data?.data?.say;
  if (say?.key.startsWith("errors.") && hasTexts(appLanguage(), "errors")) {
    const said = $t(say.key, say.values);
    if (said !== say.key) return said;
  }
  // The status line only takes plain letters, so names in it lose their æ, é and quotes. The message has all of it.
  const { message = "", statusMessage } = err?.data ?? {};
  if (statusMessage && message.replace(/[^\t\x20-\x7e]/g, "") === statusMessage) return message;
  return err?.data?.statusMessage || err?.statusMessage || err?.data?.message || fallback;
}

/** They were signed out in the meantime: to the sign-in page, and back here. */
export const signInAgain = () => navigateTo(`/login?next=${encodeURIComponent(useRoute().fullPath)}`);

type FetchOpts = NonNullable<Parameters<typeof $fetch>[1]>;

/** $fetch that shows a toast when the request fails (and still throws). */
export async function api<T = unknown>(url: string, opts: FetchOpts & { quiet?: boolean; errorTitle?: string } = {}): Promise<T> {
  const { quiet, errorTitle, ...rest } = opts;
  try {
    return (await $fetch(url, rest as never)) as T;
  } catch (e) {
    const status = (e as { statusCode?: number; status?: number }).statusCode ?? (e as { status?: number }).status;
    if (status === 401 && import.meta.client) {
      await signInAgain();
    } else if (!quiet) {
      toast.error(errorTitle ?? errorMessage(e), errorTitle ? { description: errorMessage(e) } : undefined);
    }
    throw e;
  }
}
