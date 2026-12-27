import { textsReady } from "@flawtrail/i18n/browser";
import { toast } from "@flawtrail/ui";

/** Fetches code that comes after the page, with its texts. Null, and a message, when it can't be fetched. */
export async function loadPart<T>(part: () => Promise<T>): Promise<T | null> {
  try {
    const loaded = await part();
    await textsReady();
    return loaded;
  } catch {
    toast.error($t("app.part.failed"), { id: "part", description: $t("app.part.reload") });
    return null;
  }
}
