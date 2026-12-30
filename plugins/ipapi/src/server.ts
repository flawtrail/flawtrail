import { definePlugin, type Flawtrail } from "@flawtrail/plugin-kit";
import { ASK } from "../../shared/src/api.ts";
import { ask, lookups, type Service } from "../../shared/src/lookups.ts";
import { readAnswer, type Answer } from "./answer.ts";

// ipapi.is says who hosts an address and where. It works without a key for a few addresses a day, with fewer details.

/** What it answers to somebody without a key, and a little less, so that it doesn't shut the door. */
const WITHOUT_KEY = 25;

async function ipapi(flawtrail: Flawtrail): Promise<Service> {
  const { perDay, freshDays } = flawtrail.settings as { perDay: number; freshDays: number };
  const key = await flawtrail.secrets.has("apiKey");
  const { fields } = await flawtrail.inventory.source();
  return {
    name: "ipapi.is",
    perDay: key ? perDay : Math.min(perDay, WITHOUT_KEY),
    freshDays,
    pause: 150,
    async look(address) {
      const answer = await ask<Answer>(flawtrail, "ipapi.is", `https://api.ipapi.is/?q=${encodeURIComponent(address)}`, {
        ...(key && { auth: { bearer: "apiKey" } }),
        words: (a) => a.error,
        reason: (status, a) =>
          a.error_code === "ERR_FORBIDDEN_INVALID_API_KEY"
            ? `ipapi.is doesn't accept the API key. ${ASK}`
            : status === 429
              ? key
                ? "Today's lookups with this API key are used up. It is tried again later."
                : "The lookups without an API key are used up. A key is free: fill one in under Settings → Plugins → ipapi."
              : undefined,
      });
      return answer && readAnswer(address, answer, fields);
    },
  };
}

export default definePlugin(lookups(ipapi));
