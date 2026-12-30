import type { Meta } from "@storybook/vue3-vite";
import { ref } from "vue";
import { build, diffDocuments } from "@flawtrail/core";
import { show } from "../show";

const meta: Meta = { title: "App/Findings" };
export default meta;

const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const FINDINGS = [
  { id: "1", ref: "F-01", fullRef: "PT-26-014-F01", title: "Any merchant can refund another merchant's payments", severity: "critical", state: "ready", status: "in_progress", system: { key: "PAY" }, dueAt: day(-2), updatedAt: day(-1), releasedAt: day(-9), riskUntil: null },
  { id: "2", ref: "F-02", fullRef: "PT-26-014-F02", title: "Password reset links never expire", severity: "high", state: "in_review", status: "ready_for_retest", system: { key: "PORTAL" }, dueAt: day(5), updatedAt: day(-3), releasedAt: day(-9), riskUntil: null },
  { id: "3", ref: null, fullRef: null, title: "The session cookie is sent with requests from other sites, so older browsers let another page act for the person who is signed in", severity: "low", state: "draft", status: "open", system: { key: "PORTAL" }, dueAt: day(80), updatedAt: day(-12), releasedAt: day(-20), riskUntil: null },
];

/** The queue of findings in a card. `meta` chooses what stands at the end of a row. */
export const HomeFindingList = show(
  `<div class="grid justify-items-start gap-6"><Segmented v-model="meta" size="xs" :options="['due', 'updated', 'released', 'state', 'status'].map((v) => ({ label: v, value: v }))" /><section class="sk-card w-full max-w-2xl"><h2 class="sk-card-title px-5 py-4">Waiting for you</h2><HomeFindingList :items="FINDINGS" :meta="meta" /></section></div>`,
  () => ({ FINDINGS, meta: ref("due") }),
);

export const EngFindingPicker = show(`<div class="max-w-96 rounded-lg border border-line bg-panel p-2"><EngFindingPicker :findings="FINDINGS" /></div>`, () => ({ FINDINGS }));

/** A list to search in, for one choice. */
export const FindingSearchPicker = show(
  `<FindingSearchPicker :items="items" :value="value" placeholder="Search CWE by number or name" clear-label="No CWE" width="w-96" @select="(v) => (value = v)"><Button icon="search" class="max-w-full"><span class="truncate">{{ items.find((i) => i.value === value)?.label ?? "Add a CWE" }}</span></Button></FindingSearchPicker>`,
  () => ({
    value: ref<string | null>("639"),
    items: [{ value: "284", label: "Improper access control", hint: "CWE-284" }, { value: "639", label: "Authorization bypass through a key the user controls", hint: "CWE-639" }, { value: "79", label: "Cross-site scripting", hint: "CWE-79" }],
  }),
);

/** Lines, links or chips. Pasted lines become one each. */
export const FindingListField = show(
  `<div class="grid max-w-sm gap-6">
    <FindingListField :values="hosts" editable placeholder="Host, URL or endpoint" add-label="Add target" @change="(v) => (hosts = v)" />
    <FindingListField :values="['https://cwe.mitre.org/data/definitions/639.html']" editable variant="links" add-label="Add link" />
    <FindingListField :values="tags" editable variant="chips" add-label="Add tag" @change="(v) => (tags = v)" />
    <FindingListField :values="[]" empty="Not listed" />
  </div>`,
  () => ({ hosts: ref(["POST /api/v3/refunds", "https://portal.nordlys-energi.example/invoices"]), tags: ref(["access control", "api"]) }),
);

export const FindingCvssCalculator = show(
  `<Button @click="open = true">Set the score</Button><FindingCvssCalculator v-model:open="open" vector="CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:N" />`,
  () => ({ open: ref(true) }),
);

/** The text of a finding or a page to read, in the type of the app. The editor and the report draw it themselves. */
export const EngDocText = show(
  `<div class="grid max-w-xl gap-6"><EngDocText :doc="doc" /><EngDocText :doc="null" /></div>`,
  () => ({
    doc: build.doc(
      build.p("A signed-in customer can read ", build.b("every invoice"), " by changing the number in ", build.text("/invoices/1042", "code"), "."),
      build.ol("Sign in as an ordinary customer.", "Open one of your own invoices.", "Change the number in the address."),
      build.code("http", "GET /invoices/1042 HTTP/1.1\nHost: portal.nordlys-energi.example"),
      build.table([["Address", "Answer"], ["/invoices/1042", "The invoice of another customer"]]),
    ),
  }),
);

const PICTURE = { id: "e0", caption: "", assetId: null, request: "", response: "", body: "", internal: false };
export const EngEvidence = show(
  `<div class="grid max-w-2xl gap-4"><EngEvidence v-for="e in items" :key="e.id" :item="e" /></div>`,
  () => ({
    items: [
      { ...PICTURE, id: "e1", kind: "http", caption: "The refund of another merchant goes through", request: 'POST /api/v3/refunds HTTP/1.1\nHost: pay.nordlys-energi.example\nContent-Type: application/json\n\n{"payment":"pay_1042","amount":120000}', response: 'HTTP/1.1 201 Created\nContent-Type: application/json\n\n{"refund":"re_77","merchant":"m_other"}' },
      { ...PICTURE, id: "e2", kind: "text", caption: "", body: Array.from({ length: 24 }, (_, i) => `10.20.0.${i + 1}  443/tcp  open  https`).join("\n"), internal: true },
      { ...PICTURE, id: "e4", kind: "note", caption: "", body: "Their support confirmed on the phone that the refund had left.\nThe merchant got no notice of it.\n\nWe stopped there, and returned the money the same day." },
      { ...PICTURE, id: "e3", kind: "file", caption: "Everything the scan found", assetId: "a1" },
    ],
  }),
);

/** An agent, an app or an API key changed a text. On findings, reports in the inbox and sections of the report. */
export const ChangedNote = show(
  `<div class="grid max-w-xl gap-3"><ChangedNote :change="{ by: 'Recon agent', via: '', at }" /><ChangedNote :change="{ by: 'Aisha Rahman', via: 'Claude Code', at }"><Button size="xs" variant="secondary" icon="check">Mark as read</Button></ChangedNote><ChangedNote :change="{ by: 'Recon agent', via: '', at }" added /></div>`,
  () => ({ at: new Date(Date.now() - 5 * 60_000).toISOString() }),
);

/** Two versions of a text, paragraph by paragraph: only what differs, or all of it. */
export const DocCompare = show(
  `<div class="grid max-w-xl gap-4"><Switch v-model="all" label="Full text" /><DocCompare :rows="rows" :all="all" /></div>`,
  () => ({
    all: ref(true),
    rows: diffDocuments(
      build.doc(build.p("The portal was tested in November."), build.p("Any customer can read the invoices of others."), build.p("Nothing else was found.")),
      build.doc(build.p("The portal was tested in November and December."), build.p("Any customer can read the invoices of others."), build.p("Fix that first.")),
    ),
  }),
);

/** Only where a finger is used: open it on a phone, or as one in the developer tools of the browser. */
export const TakePicture = show(
  `<div class="grid justify-items-start gap-4"><div class="flex gap-2"><TakePicture @taken="(f) => (name = f.name)" /><TakePicture size="xs" variant="ghost" @taken="(f) => (name = f.name)" /></div><p class="text-sm text-muted">{{ name }}</p></div>`,
  () => ({ name: ref("No picture yet") }),
);
