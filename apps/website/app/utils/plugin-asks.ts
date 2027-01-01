import type { PluginPermission } from "@flawtrail/plugin-kit/permissions";

/** What a plugin may do, in a word or two for a table. The whole sentence is on the plugin's own page. */
const ASKS: Record<PluginPermission, { reads: string } | { changes: string }> = {
  "read:customers": { reads: "customer names" },
  "read:documents": { reads: "its documents and history" },
  "read:document-links": { reads: "system and image names" },
  "write:documents": { changes: "its documents" },
  "read:engagements": { reads: "engagements" },
  "read:people": { reads: "names and roles" },
  "read:away": { reads: "who is away" },
  "read:systems": { reads: "systems" },
  "read:inventory-services": { reads: "observed ports on assets linked to this source" },
  "read:inventory": { reads: "public addresses and domains" },
  "read:findings": { reads: "findings" },
  "read:drafts": { reads: "drafts" },
  "read:evidence": { reads: "evidence" },
  "read:report": { reads: "reports" },
  "write:remediation": { changes: "tickets and fixes" },
  "write:comments": { changes: "comments" },
  "write:notes": { changes: "the journal" },
  "write:engagements": { changes: "engagements" },
  "write:scope": { changes: "the scope" },
  "write:triage": { changes: "triage" },
  "write:accept": { changes: "triage" },
  "write:inbox": { changes: "the inbox" },
  "write:templates": { changes: "templates" },
  "write:away": { changes: "who is away" },
  "write:inventory": { changes: "the asset inventory" },
};

/** As a list in a sentence, that begins with a capital letter. */
function listed(words: string[]) {
  const text = [...new Set(words)].join(", ");
  return text && text[0]!.toUpperCase() + text.slice(1);
}

/** What stands in a plugin.json, for the three columns of the table. An empty text is nothing. */
export const asksOf = (permissions: string[], hosts: string[]) => {
  const all = permissions.map((p) => ASKS[p as PluginPermission]);
  return {
    reads: listed(all.flatMap((a) => ("reads" in a ? a.reads : []))),
    changes: listed(all.flatMap((a) => ("changes" in a ? a.changes : []))),
    // "{site}" is an address that somebody writes in the settings.
    reaches: [...new Set(hosts.map((h) => (h.startsWith("{") ? "The address you give it" : h)))],
  };
};
