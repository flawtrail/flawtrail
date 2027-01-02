import type { Meta } from "@storybook/vue3-vite";
import { ref } from "vue";
import { WIDGET_IDS } from "@flawtrail/core";
import { show } from "../show";

const meta: Meta = { title: "App/Home" };
export default meta;

const at = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const day = (days: number) => at(days).slice(0, 10);
const none = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
const finding = (id: string, title: string, severity: string, more = {}) => ({ id, ref: `F-0${id}`, fullRef: `PT-26-014-F0${id}`, title, severity, state: "ready", status: "open", system: { key: "PAY" }, dueAt: at(20), updatedAt: at(-1), releasedAt: at(-9), riskUntil: null, ...more });
const findings = [
  finding("1", "Any merchant can refund another merchant's payments", "critical", { dueAt: at(-2), riskUntil: at(9) }),
  finding("2", "Password reset links never expire", "high", { dueAt: at(5), riskUntil: at(40) }),
  finding("3", "The session cookie is sent with requests from other sites", "low", { dueAt: at(80), riskUntil: at(75) }),
];
const engagement = (id: string, title: string, more = {}) => ({ id, code: `PT-26-0${id}`, title, type: "web", status: "active", startDate: day(-5), endDate: day(6), findings: { severity: { ...none, high: 2, medium: 3 }, triage: 4, inReview: 1 }, ...more });
const ingrid = { id: "ingrid", name: "Ingrid Solberg" }, jonas = { id: "jonas", name: "Jonas Berg" }, recon = { id: "recon", name: "Recon agent", kind: "agent" };

const asset = (id: string, key: string, more = {}) => ({ id, type: "ip", key, name: "", hostname: "", exposure: "exposed", whose: null, ...more });
const nmap = { source: { id: "nmap", name: "Nmap", kind: "import" }, by: null, observedAt: at(-1), at: at(-1), label: "" };

/** What every widget shows, by the widget: the answer of /api/home. */
const DATA = {
  queue: { counts: { requests: 1, triage: 4, review: 1, changes: 1, retests: 1, mine: 0, overdue: 0, expiring: 0, inbox: 3, asks: 1, askedBack: 0 }, asks: [{ id: "1", title: "Customer portal", state: "waiting", news: "asked", mine: false, askedBy: "Maria Haugen", customer: null, question: "", neededBy: day(75), testedAt: null, planned: null, sentAt: at(-0.1), updatedAt: at(-0.1) }], requests: [{ id: "1", title: "Comment on the ticket", askedBy: "Recon agent", askedAt: at(-0.1), engagement: { id: "14", code: "PT-26-014", title: "Payments API" }, finding: { id: "2", title: "Password reset links never expire" } }], queues: { review: [findings[0]], changes: [findings[1]], retests: [findings[2]] }, triage: [{ id: "14", code: "PT-26-014", title: "Payments API", submissions: 4 }] },
  agents: {
    bySeverity: { ...none, critical: 1, high: 1, low: 2 },
    items: [
      { id: "1", title: "Unknown server with an outdated file transfer service", severity: "critical", source: "agent", from: "Recon agent", createdAt: at(-0.2), engagement: null },
      { id: "2", title: "Authorization difference on GET /v2/readings when meterId is an array", severity: "high", source: "agent", from: "API fuzzing agent", createdAt: at(-1), engagement: { id: "16", code: "PT-26-016" } },
      { id: "3", title: "TLS 1.0 and 1.1 accepted", severity: "low", source: "import", from: "nuclei: deprecated-tls", createdAt: at(-3), engagement: { id: "14", code: "PT-26-014" } },
    ],
  },
  inbox: {
    total: 2,
    items: [
      { id: "1", title: "Message broker answers without a password", severity: "high", source: "agent", reporter: recon, system: null, createdAt: at(-0.3) },
      { id: "2", title: "Invoice PDFs open for anyone with the link", severity: "medium", source: "manual", reporter: jonas, system: { name: "Customer portal" }, createdAt: at(-1) },
    ],
  },
  retests: { items: [findings[1]], total: 1 },
  numbers: { mine: 6, overdue: 1, dueSoon: 2, expiring: 0 },
  deadlines: findings,
  released: findings.slice(0, 2),
  expiring: findings.slice(0, 1),
  systems: [{ id: "1", key: "PORTAL", name: "Customer portal", risk: { open: { ...none, high: 1, medium: 2, low: 1 }, overdue: 1 } }, { id: "2", key: "APP", name: "Mobile app", risk: { open: none, overdue: 0 } }],
  posture: { open: { critical: 1, high: 4, medium: 9, low: 6, info: 2 }, overdue: 3 },
  due: { items: findings.slice(0, 2), overdue: 1, soon: 1 },
  months: Array.from({ length: 12 }, (_, i) => ({ start: new Date(Date.UTC(2026, i, 1)).toISOString(), critical: i % 5 === 0 ? 1 : 0, high: (i * 3) % 4, medium: (i * 5) % 6, low: (i * 2) % 5, info: i % 3 })),
  fixes: [
    { severity: "critical", fixed: 3, days: 9, deadline: 7 },
    { severity: "high", fixed: 11, days: 21, deadline: 30 },
    { severity: "medium", fixed: 14, days: 48.5, deadline: 90 },
    { severity: "low", fixed: 0, days: null, deadline: 180 },
    { severity: "info", fixed: 0, days: null, deadline: null },
  ],
  worst: [
    { system: { id: "1", key: "PORTAL", name: "Customer portal" }, open: 9, risk: 61, counts: { ...none, high: 4, medium: 5 } },
    { system: { id: "2", key: "SCADA", name: "SCADA historian" }, open: 4, risk: 48, counts: { ...none, critical: 1, high: 3 } },
    { system: null, open: 1, risk: 2, counts: { ...none, low: 1 } },
  ],
  risks: { active: 4, items: findings.slice(1) },
  engagements: { everyone: false, items: [engagement("16", "Smart meter backend and mobile app"), engagement("14", "Payments API", { status: "reporting" })], more: 2 },
  weeks: {
    from: day(-((new Date().getUTCDay() + 6) % 7)),
    weeks: 6,
    items: [
      { id: "16", code: "PT-26-016", title: "Smart meter backend and mobile app", status: "active", start: day(-5), end: day(6) },
      { id: "14", code: "PT-26-014", title: "Payments API", status: "reporting", start: day(-20), end: day(2) },
      { id: "17", code: "PT-27-001", title: "Remote access VPN", status: "planned", start: day(18), end: day(27) },
    ],
    more: 1,
  },
  workload: { days: 20, people: [{ ...ingrid, booked: 14, away: 0 }, { ...jonas, booked: 8, away: 5 }, { id: "aisha", name: "Aisha Rahman", booked: 0, away: 0 }] },
  away: [{ person: jonas, kind: "holiday", name: "", start: day(-2), end: day(5) }, { person: ingrid, kind: "conference", name: "Black Hat", start: day(12), end: day(14) }],
  reports: [
    { id: "2", number: 2, versionLabel: "1.1", createdAt: at(-3), engagement: { id: "11", code: "PT-26-011", title: "Customer portal" } },
    { id: "1", number: 1, versionLabel: "", createdAt: at(-60), engagement: { id: "8", code: "PT-26-008", title: "SCADA historian" } },
  ],
  activity: [
    { id: "1", action: "commented", label: "commented on", icon: "message-square", createdAt: at(-0.1), actor: jonas, engagement: { id: "14", code: "PT-26-014" }, finding: { id: "2", ref: "F-02", title: "Password reset links never expire" } },
    { id: "2", action: "submitted", label: "submitted", icon: "bot", createdAt: at(-1), actor: recon, engagement: { id: "16", code: "PT-26-016" }, finding: { id: "9", ref: null, title: "GraphQL introspection enabled on the app gateway" } },
  ],
  asked: [
    { id: "1", title: "Payments API", state: "question", news: "asked", mine: true, askedBy: "Erik Dahl", customer: null, question: "Which environment can we use?", neededBy: day(60), testedAt: null, planned: null, sentAt: at(-3), updatedAt: at(-1) },
    { id: "2", title: "Customer portal", state: "waiting", news: "asked", mine: true, askedBy: "Erik Dahl", customer: null, question: "", neededBy: day(75), testedAt: null, planned: null, sentAt: at(-2), updatedAt: at(-2) },
    { id: "3", title: "Smart meter backend", state: "planned", news: "asked", mine: true, askedBy: "Erik Dahl", customer: null, question: "", neededBy: null, testedAt: null, planned: { start: day(12), end: day(23) }, sentAt: at(-9), updatedAt: at(-6) },
  ],
  assetChanges: [
    { asset: asset("1", "10.42.16.24", { hostname: "portal-01.aster.internal" }), change: { ...nmap, id: "1", kind: "service", what: "8443/tcp", before: null, after: { state: "open", port: 8443, transport: "tcp", name: "https" }, at: at(-0.1) }, more: 2 },
    { asset: asset("2", "staging.portal.aster.example", { type: "domain", whose: { id: "aster", name: "Aster AS" } }), change: { ...nmap, id: "2", kind: "exposure", what: "", before: { level: "internal" }, after: { level: "exposed" } }, more: 0 },
  ],
  newAssets: { of: "aster", days: 14, total: 12, types: ["ip", "domain"], items: [asset("3", "192.0.2.118", { at: at(-3) }), asset("4", "asterpay.example", { type: "domain", at: at(-9) })] },
  exposed: { of: "aster", days: 30, counts: { exposed: 24, restricted: 0, internal: 611, unknown: 5 }, each: [], found: 2, items: [asset("3", "192.0.2.118", { at: at(-3) }), asset("5", "198.51.100.180", { hostname: "relay.aster.example", at: at(-20) })], ownerless: 3 },
  certificates: {
    of: "aster", days: 30, expired: 1, soon: 2,
    items: [
      { id: "1", subject: "CN=old.aster.example", names: ["old.aster.example"], notAfter: at(-6), asset: asset("6", "old.aster.example", { type: "domain" }), more: 0 },
      { id: "2", subject: "CN=*.aster.example", names: ["*.aster.example"], notAfter: at(8), asset: asset("7", "portal.aster.example", { type: "domain" }), more: 11 },
      { id: "3", subject: "CN=reports.aster.example", names: ["reports.aster.example"], notAfter: at(27), asset: asset("8", "192.0.2.140"), more: 0 },
    ],
  },
  assetReview: {
    of: null, total: 13, more: 0,
    items: [
      { whose: { id: "aster", name: "Aster AS" }, source: "recon", name: "Recon agent", count: 9, kinds: [{ kind: "new", count: 6 }, { kind: "exposure", count: 3 }] },
      { whose: { id: "orbit", name: "Orbit AS" }, source: "nmap", name: "Nmap", count: 4, kinds: [{ kind: "new", count: 4 }] },
    ],
  },
  note: "Ask the owner of PORTAL for a second test account before Monday.",
};
const STANDARD = { main: [{ id: "queue" }, { id: "engagements" }], side: [{ id: "posture" }, { id: "activity" }] };
const OWN = { main: [{ id: "agents" }, { id: "months" }, { id: "due", half: true }, { id: "fixes", half: true }, { id: "weeks" }], side: [{ id: "posture" }, { id: "workload" }, { id: "note" }] };
const HOME = { counts: DATA.queue.counts, submissions: 4, layout: OWN, standard: STANDARD, offered: WIDGET_IDS, widgets: DATA };

/** One widget, as wide as it is in the wide column and in the narrow one. */
const one = (tag: string) => show(`<div class="flex flex-wrap items-start gap-6"><div class="@container/widget w-full max-w-2xl">${tag}</div><div class="@container/widget w-full max-w-80">${tag}</div></div>`, () => ({ d: DATA }));

export const HomeQueue = one(`<HomeQueue v-bind="d.queue" />`);
export const HomeAgents = one(`<HomeAgents :data="d.agents" />`);
export const HomeInbox = one(`<HomeInbox :data="d.inbox" />`);
export const HomeNumbers = one(`<HomeNumbers :data="d.numbers" />`);
export const HomeSystems = one(`<HomeSystems :data="d.systems" />`);
export const HomeMonths = one(`<HomeMonths :data="d.months" />`);
/** A bar that crosses the line took longer than the deadline. */
export const HomeFixes = one(`<HomeFixes :data="d.fixes" />`);
export const HomeWorst = one(`<HomeWorst :data="d.worst" />`);
export const HomeEngagements = one(`<HomeEngagements :data="d.engagements" />`);
export const HomeWeeks = one(`<HomeWeeks :data="d.weeks" />`);
export const HomeWorkload = one(`<HomeWorkload :data="d.workload" />`);
export const HomeAway = one(`<HomeAway :data="d.away" />`);
export const HomeReports = one(`<HomeReports :data="d.reports" />`);
export const HomeActivity = one(`<HomeActivity :items="d.activity" />`);
/** The last change of each asset. It says whose it is when somebody sees more than one inventory. */
export const HomeAssetChanges = one(`<HomeAssetChanges :data="d.assetChanges" />`);
export const HomeNewAssets = one(`<HomeNewAssets :data="d.newAssets" />`);
export const HomeExposed = one(`<HomeExposed :data="d.exposed" />`);
export const HomeCertificates = one(`<HomeCertificates :data="d.certificates" />`);
export const HomeAssetReview = one(`<HomeAssetReview :data="d.assetReview" />`);
export const HomeNote = one(`<HomeNote :data="d.note" />`);
/** A question back, one that waits, and one that is planned. */
export const HomeAsked = one(`<HomeAsked :data="d.asked" />`);
/** The widgets that are a list of findings. */
export const HomeFindings = one(`<HomeFindings title="Overdue and due soon" about="1 overdue, 1 due within 14 days." to="/findings" :items="d.due.items" meta="due" />`);
export const HomeFindingsEmpty = one(`<HomeFindings title="Overdue and due soon" to="/findings" :items="[]" meta="due" empty="Nothing is overdue, and nothing is due in the next 14 days." />`);
/** What was reported and waits for a person: the inside of HomeAgents and HomeInbox. */
export const HomeReported = one(`<div class="sk-card overflow-hidden"><HomeReported :items="[{ id: '1', title: 'Message broker answers without a password', severity: 'high', icon: 'bot', from: 'Recon agent', place: 'Shared inbox', createdAt: d.inbox.items[0].createdAt, to: '/inbox' }]" :more="2" empty="" /></div>`);
/** The frame of most widgets. */
export const HomeCard = one(`<HomeCard title="A widget" about="One line about what is in it." to="/findings"><p class="border-t border-line p-5 text-sm text-ink-2">What it shows.</p></HomeCard>`);

/** Any widget by its name. Without data it is still on its way. */
export const HomeWidget = show(
  `<div class="grid max-w-xl gap-4"><Select v-model="id" label="Widget" :options="ids.map((value) => ({ value, label: value }))" /><div class="@container/widget"><HomeWidget :id="id" :data="data" /></div><div class="@container/widget"><HomeWidget :id="id" :data="{}" /></div></div>`,
  () => ({ id: ref("worst"), ids: HOME.offered, data: DATA }),
);
/** The page as somebody made it. */
export const HomeBoard = show(`<HomeBoard :layout="layout" :data="data" />`, () => ({ layout: OWN, data: DATA }));
/** A widget while the page is arranged. */
export const HomeTile = show(
  `<div class="grid max-w-3xl gap-6"><div class="@container/column"><HomeTile :widget="{ id: 'due' }" column="main" :data="data" first /></div><div class="max-w-sm"><HomeTile :widget="{ id: 'posture' }" column="side" :data="data" last /></div><div class="max-w-sm"><HomeTile :widget="{ id: 'released' }" column="side" :data="{ released: [] }" /></div></div>`,
  () => ({ data: DATA }),
);
/** Arranging the page: drag the widgets, or use their buttons and the arrow keys. */
export const HomeEditor = show(`<HomeEditor :home="home" :save="async () => {}" />`, () => ({ home: HOME }));
/** What there is to add. */
export const HomeGallery = show(`<Button @click="open = true">Add widgets</Button><HomeGallery v-model:open="open" :offered="offered" :used="used" @add="used.push($event)" />`, () => ({ open: ref(true), offered: HOME.offered, used: ref(["queue", "posture"]) }));
