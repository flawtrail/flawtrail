import type { Meta } from "@storybook/vue3-vite";
import { ref } from "vue";
import { show } from "../show";

// How far something from outside is trusted. Always said in the same way.
const meta: Meta = { title: "App/Plugins" };
export default meta;

/** A plugin's own drawing as an address for <img>. */
const OWN = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="15" fill="#5b45d6"/><path d="M14 22h36v8a4 4 0 0 0 0 8v8H14v-8a4 4 0 0 0 0-8z" fill="#fff"/></svg>')}`;
const CARD = { id: "jira", name: "Jira", icon: "ticket", iconImage: OWN, publisher: "Flawtrail", description: "Makes an issue of a finding and keeps the two in step.", repository: null, installed: false, versions: [], newest: { version: "1.4.0", trust: "official" } };

/** Its own drawing just as it is, or its Lucide icon on a neutral tile. In the sizes it is used in. */
export const PluginIcon = show(
  `<div class="grid w-fit gap-5"><div v-for="iconImage in drawings" :key="iconImage" class="flex items-center gap-5"><PluginIcon v-for="size in [20, 36, 40, 48]" :key="size" :plugin="{ icon: 'ticket', iconImage }" :size="size" /></div></div>`,
  () => ({ drawings: [OWN, ""] }),
);

export const PluginTrust = show(`<div class="flex flex-wrap gap-2"><PluginTrust v-for="t in ['official', 'reviewed', 'unreviewed', 'private', 'untrusted']" :key="t" :trust="t" /></div>`);

export const PluginUntrusted = show(`<div class="max-w-xl"><PluginUntrusted title="Untrusted: nobody checked this plugin"><p>It comes from <strong class="font-semibold text-ink">git.nordlys-energi.example/tools/scanner</strong>. Whoever controls that repository decides what it does.</p><Checkbox label="I know who runs this repository, and I trust them with this" /></PluginUntrusted></div>`);

/** What is new in a version, as its maker wrote it: sentences, points, or both. */
export const PluginNews = show(`<div class="grid max-w-xl gap-6"><PluginNews v-for="notes in news" :key="notes" :notes="notes" /></div>`, () => ({
  news: ["- Tickets keep their priority when the severity changes.\n- Works with projects that ask for a component.", "The address can end with a slash.\n\n- Labels with spaces are written with dashes."],
}));

export const PluginCard = show(
  `<ul class="grid max-w-4xl gap-4 sm:grid-cols-3"><PluginCard v-for="p in plugins" :key="p.id" :plugin="p" /></ul>`,
  () => ({
    plugins: [
      CARD,
      { ...CARD, id: "nessus", name: "Nessus", icon: "radar", iconImage: "", publisher: "Fjellvakt Security", description: "Brings in the results of a scan.", installed: true, newest: { version: "0.9.2", trust: "reviewed" } },
      { ...CARD, id: "own", name: "Own scanner", icon: "terminal", iconImage: "", publisher: "Nordlys Energi", description: "Reads the export of a scanner we wrote.", repository: { url: "https://git.nordlys-energi.example/tools/scanner" }, newest: { version: "0.1.0", trust: "untrusted" } },
    ],
  }),
);

/** Everything a plugin can show in a panel or a widget, in the width of each. */
export const PluginBlocks = show(
  `<div class="flex flex-wrap items-start gap-6"><div class="sk-card w-full max-w-xl p-5"><PluginBlocks :blocks="blocks" :actions="['again']" :plugin="plugin" /></div><div class="sk-card w-full max-w-72 p-5"><PluginBlocks :blocks="blocks" :actions="['again']" :plugin="plugin" /></div></div>`,
  () => ({
    plugin: { ...CARD, actions: [{ id: "again", label: "Look again", icon: "refresh-cw" }] },
    blocks: [
      { type: "numbers", items: [{ value: 14, label: "With a ticket", href: "/findings" }, { value: 3, label: "Without a ticket", tone: "warning" }, { value: 0, label: "Done in Jira, open here", tone: "warning" }] },
      { type: "bars", items: [{ label: "Payments API", value: 9, href: "/systems/1" }, { label: "Customer portal", value: 4 }, { label: "Remote access VPN", value: 1, tone: "danger" }] },
      { type: "bars", of: 20, items: [{ label: "Ingrid Solberg", value: 14, text: "14 of 20 days" }] },
      { type: "list", title: "No ticket yet", items: [{ text: "Any merchant can refund another merchant's payments", detail: "PT-26-014-F01, Payments API", href: "/findings/1" }, { text: "Password reset links never expire", detail: "PT-26-011-F03, Customer portal", href: "/findings/2" }] },
      { type: "facts", items: [{ label: "Status", value: "In progress", tone: "info" }, { label: "Ticket", value: "SEC-41", href: "https://jira.nordlys-energi.example/browse/SEC-41" }] },
      { type: "note", tone: "warning", text: "The ticket is closed, but the finding is still open." },
      { type: "text", text: "Looked 4 minutes ago." },
      { type: "table", columns: ["Number", "Score", "Exploited"], rows: [["CVE-2021-44228", { text: "10.0", tone: "danger" }, "Yes"], ["CVE-2014-0160", "7.5", "Yes"]] },
    ],
  }),
);

const FIELDS = [
  { key: "text", label: "Comment", description: "", type: "text", long: true, max: 2000, optional: false },
  { key: "resolve", label: "Ask them to close it", description: "", type: "boolean", optional: true },
  { key: "labels", label: "Labels", description: "", type: "list", max: 5, optional: true },
  { key: "priority", label: "Priority", description: "", type: "choice", options: ["High", "Normal"], optional: true },
];
const ASKED = { id: "1", title: "Comment on the ticket", button: "Send", text: "The fix is live, and the link from yesterday no longer works. Can you check the older ones too?\n\nThose were sent before the release.", askedBy: "Recon agent", askedAt: new Date(Date.now() - 720_000).toISOString(), answer: "" };

/** What an agent wants to send, with the finding. With a button of its own, and where one stands beside it. */
export const PluginAsked = show(`<div class="grid max-w-md gap-4"><PluginAsked :asked="asked" button /><PluginAsked :asked="failed" /></div>`, () => ({ asked: ASKED, failed: { ...ASKED, answer: "Jira didn't answer." } }));

/** The same, to read and change before it is sent. */
export const RequestFields = show(
  `<div class="max-w-xl"><RequestFields v-model="values" :fields="fields" :wrong="{ field: 'labels', message: 'At most five.' }" /></div>`,
  () => ({ fields: FIELDS, values: ref({ text: ASKED.text, resolve: true, labels: ["security", "payments"], priority: "High" }) }),
);

/** What an administrator approves. Here a new version, which asks for more than the one before. */
export const PluginAbout = show(`<div class="max-w-xl"><PluginAbout :about="about" :fresh="about.fresh" /></div>`, () => ({
  about: {
    permissions: [{ key: "read:findings", label: "Read released findings" }, { key: "write:comments", label: "Comment on findings" }],
    tools: [
      { key: "read:find_ticket", name: "jira_find_ticket", title: "Find the ticket of a finding", description: "Says which issue follows a finding.", level: "read" },
      { key: "write:link_ticket", name: "jira_link_ticket", title: "Link a ticket to a finding", description: "Keeps the number with the finding.", level: "write" },
      { key: "ask:comment", name: "jira_comment", title: "Comment on the ticket", description: "Writes on the issue.", level: "ask" },
    ],
    hosts: ["jira.nordlys-energi.example"], settings: [], secrets: [{ label: "API token", hosts: ["jira.nordlys-energi.example"] }], events: ["A finding was released"], schedules: [{ label: "Check the tickets of open findings", every: "15m" }], hooks: [], adds: [], keys: [], screens: false,
    fresh: { permissions: [], hosts: [], tools: ["ask:comment"] },
  },
}));

/** Within Flawtrail, and to another site. */
export const PluginLink = show(`<p class="text-sm text-ink-2">See <PluginLink href="/findings">the findings</PluginLink> or <PluginLink href="https://jira.nordlys-energi.example/browse/PAY-81">PAY-81</PluginLink>.</p>`);

/** What plugins say before a delivery. */
export const PluginChecks = show(
  `<div class="grid max-w-xl gap-5"><PluginChecks :checks="[]" loading /><PluginChecks :checks="checks" /></div>`,
  () => ({
    checks: [
      { plugin: "jira", name: "Jira", label: "Issues", error: "", messages: [{ tone: "warning", message: "F-03 has no issue yet", href: "/findings/3" }, { tone: "info", message: "Two issues were closed since the last version", href: "" }] },
      { plugin: "words", name: "House style", label: "Wording", error: "It took too long.", messages: [] },
    ],
  }),
);
