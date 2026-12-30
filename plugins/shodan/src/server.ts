import { definePlugin, type Flawtrail } from "@flawtrail/plugin-kit";
import { documents } from "../../shared/src/assets.ts";
import { ask, lookups, type Service } from "../../shared/src/lookups.ts";
import { hostsIn, readHost, type Host } from "./host.ts";

// Shodan scans the internet and keeps what answered. This asks what it has about an address: it sends nothing to the address
// itself. A lookup of a host uses no query credits.

const API = "https://api.shodan.io/shodan/host/";

type Answer = Host & { error?: string };

function shodan(flawtrail: Flawtrail): Service {
  const { perDay, freshDays } = flawtrail.settings as { perDay: number; freshDays: number };
  return {
    name: "Shodan",
    perDay,
    freshDays,
    // It answers one request a second.
    pause: 1100,
    async look(address) {
      const host = await ask<Answer>(flawtrail, "Shodan", API + encodeURIComponent(address), { auth: { query: ["key", "apiKey"] }, words: (a) => a.error });
      return host?.ip_str ? readHost(host) : null;
    },
  };
}

export default definePlugin({
  ...lookups(shodan),
  importers: {
    export({ text }) {
      const hosts = hostsIn(documents(text));
      if (!hosts.length) throw new Error("There is nothing from Shodan in this file. Download the results of a search as JSON on shodan.io. A file that ends in .gz has to be unpacked first.");
      return { issues: [], assets: hosts.map(readHost) };
    },
  },
});
