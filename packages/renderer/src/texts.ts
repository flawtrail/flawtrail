import { hasTexts } from "@flawtrail/i18n";
import { shallowRef } from "vue";

// A server has the fixed texts of reports in every language. A browser starts with
// English and fetches another language with the first report that is written in it.

let fetchFrom: ((language: string) => Promise<void>) | null = null;
let noted: ((language: string) => void) | null = null;
const fetching = new Map<string, Promise<void>>();
const arrived = shallowRef(0);

/** How a browser gets them. */
export function fetchReportTexts(from: (language: string) => Promise<void>): void {
  fetchFrom = from;
}
/** For a server, which tells the browser what it has drawn a page with. */
export function noteReportTexts(note: (language: string) => void): void {
  noted = note;
}

/** Waits for a language, so that a report isn't drawn twice. Without a connection its fixed texts are in English. */
export async function reportTexts(language: string): Promise<void> {
  if (!fetchFrom || hasTexts(language, "reports")) return;
  let now = fetching.get(language);
  if (!now) {
    now = fetchFrom(language)
      .then(() => void arrived.value++)
      .catch(() => {})
      .finally(() => fetching.delete(language));
    fetching.set(language, now);
  }
  await now;
}

/** Something is drawn in this language. Without its texts it is drawn again when they arrive. */
export function drawnIn(language: string): void {
  void arrived.value;
  noted?.(language);
  void reportTexts(language);
}
