import { definePlugin, type Flawtrail } from "@flawtrail/plugin-kit";
import { documents } from "../../shared/src/assets.ts";
import { ask, lookups, type Service } from "../../shared/src/lookups.ts";
import { hostsIn, readHost, type Host } from "./host.ts";

// Censys scans the whole internet all the time. This asks what it has about an address: it sends nothing to the address
// itself. Version 3 of the platform's API, with one lookup of a host for each address.

const API = "https://api.platform.censys.io/v3/global/asset/host/";

/** The API writes mistakes in two ways, and the way in front of it in a third. */
interface Answer {
  result?: { resource?: Host };
  title?: string;
  detail?: string;
  errors?: { message?: string }[] | null;
  error?: { message?: string; reason?: string };
}
const words = (a: Answer) => a.detail || a.error?.message || a.error?.reason || a.errors?.[0]?.message || a.title;

function censys(flawtrail: Flawtrail): Service {
  const { organisation, perDay, freshDays } = flawtrail.settings as { organisation: string | null; perDay: number; freshDays: number };
  return {
    name: "Censys",
    paidIn: "credit",
    perDay,
    freshDays,
    pause: 300,
    async look(address) {
      const query = organisation?.trim() ? `?organization_id=${encodeURIComponent(organisation.trim())}` : "";
      const answer = await ask<Answer>(flawtrail, "Censys", `${API}${encodeURIComponent(address)}${query}`, {
        auth: { bearer: "apiKey" },
        words,
        reason: (status) => (status === 422 ? "Censys can't use the organisation ID. Check it in Settings → Plugins → Censys, or leave it empty for a free account." : undefined),
      });
      const host = answer?.result?.resource;
      return host?.ip ? readHost(host) : null;
    },
  };
}

export default definePlugin({
  ...lookups(censys),
  importers: {
    export({ text }) {
      const hosts = hostsIn(documents(text));
      if (!hosts.length) throw new Error("There is no Censys host in this file. Save a host as JSON on platform.censys.io, or an answer of its API.");
      return { issues: [], assets: hosts.map(readHost) };
    },
  },
});
