import type { Row } from "@flawtrail/db";
import { text } from "@flawtrail/i18n";
import type { H3Event } from "h3";
import { aiErrorMessage, aiStream } from "../ai";
import type { SessionUser } from "../auth";

// The assistant in the asset inventory. It reads what somebody typed or pasted, or the text of a finding, and answers with
// what to search for. Nothing of what is in the inventory is sent: no address, no name, no owner and no tag.

const MAX_MS = 60_000;
class NoAnswer extends Error {}

interface Question<T> {
  user: SessionUser;
  org: Row<"OrgSettings">;
  /** For the activity log, which never has the text itself. */
  action: "read_advisory" | "write_inventory_search";
  about: { entityType: "inventory"; entityId: null } | { entityType: "finding"; entityId: string; findingId: string; engagementId: string };
  system: string;
  prompt: string;
  /** The answer, or null when it can't be used. */
  read: (answer: string) => T | null;
}
/** Asks, and streams the answer once it is whole and has been read. */
export async function askAssistant<T>(event: H3Event, { user, org, action, about, system, prompt, read }: Question<T>) {
  const language = await languageOf(event);
  const started = Date.now();
  return sendEvents(
    event,
    async (send, signal) => {
      const limit = AbortSignal.any([signal, AbortSignal.timeout(MAX_MS)]);
      let said: T | null = null;
      let attempts = 0;
      // Now and then an answer isn't in the form we asked for; a second try nearly always is.
      while (!said && attempts < 2) {
        attempts++;
        let answer = "";
        for await (const delta of aiStream(org, { system, user: prompt, depth: "passage", signal: limit })) answer += delta;
        said = read(answer);
      }
      await recordActivity(event, { actor: user, action: "used_ai", ...about, metadata: { action, provider: org.aiProvider, chars: prompt.length, attempts, ms: Date.now() - started } });
      if (!said) throw new NoAnswer();
      send("done", said);
    },
    (e) => (e instanceof NoAnswer ? text(language, "errors.inventory.ask.unusable") : e instanceof Error && e.name === "TimeoutError" ? text(language, "errors.inventory.ask.slow") : aiErrorMessage(e)),
  );
}
