import type { StarterExample } from "./reference";

export const REPORT_STARTERS: StarterExample[] = [
  {
    id: "engagement-brief",
    name: "engagement-brief",
    label: "Engagement brief",
    description: "Show the engagement, lead and testing window on a report cover.",
    icon: "briefcase",
    inline: false,
    args: [
      { key: "heading", label: "Override title", kind: "text", default: "", help: "Leave blank to use the engagement title." },
      { key: "showLead", label: "Show engagement lead", kind: "boolean", default: true },
    ],
    template: `<section class="brief">
  <div class="ref">{{ report.engagement.code }} · {{ report.engagement.type }}</div>
  <h3>{{ heading || report.engagement.title || doc.title }}</h3>
  <div class="facts">
    <div v-if="showLead && report.engagement.lead">
      <span>{{ lang === "nb" ? "Ansvarlig" : "Lead" }}</span>
      {{ report.engagement.lead }}
    </div>
    <div v-if="report.engagement.startDate || report.engagement.endDate">
      <span>{{ lang === "nb" ? "Testperiode" : "Testing window" }}</span>
      {{ report.engagement.startDate ? formatDate(report.engagement.startDate, "short") : "…" }}
      – {{ report.engagement.endDate ? formatDate(report.engagement.endDate, "short") : "…" }}
    </div>
  </div>
</section>`,
    css: `.brief { border: 1px solid var(--d-border); border-top: 4px solid var(--d-primary); border-radius: 2mm; padding: 5mm; background: var(--d-surface); font-family: var(--d-font-heading); }
.ref { color: var(--d-primary); font-size: 0.8em; text-transform: uppercase; letter-spacing: 0.09em; font-weight: 700; }
h3 { color: var(--d-heading); font-size: 1.7em; margin: 1.5mm 0 0; }
.facts { display: flex; flex-wrap: wrap; gap: 3mm 8mm; font-weight: 600; }
.facts div { padding-top: 4mm; }
.facts span { display: block; font-size: 0.85em; color: var(--d-muted); font-weight: 400; }`,
  },
  {
    id: "scope-snapshot",
    name: "scope-snapshot",
    label: "Scope snapshot",
    description: "Compare included and excluded items, with optional notes on exclusions.",
    icon: "target",
    inline: false,
    args: [
      { key: "showExclusions", label: "List exclusions", kind: "boolean", default: true },
      { key: "showNotes", label: "Include reasons", kind: "boolean", default: true },
    ],
    template: `<section class="scope">
  <h4>{{ lang === "nb" ? "Omfang" : "Scope snapshot" }}</h4>
  <template v-if="report.scope.length">
    <div class="counts">
      <div><strong>{{ count(report.scope, s => s.inScope) }}</strong>{{ lang === "nb" ? "Inkludert" : "In scope" }}</div>
      <div><strong>{{ count(report.scope, s => !s.inScope) }}</strong>{{ lang === "nb" ? "Utelatt" : "Excluded" }}</div>
    </div>
    <div class="track"><div :style="{ width: (100 * count(report.scope, s => s.inScope) / report.scope.length) + '%' }"></div></div>
    <template v-if="showExclusions">
      <div class="item" v-for="item in report.scope.filter(s => !s.inScope)">
        <span>{{ item.value }}</span>
        <div v-if="showNotes && item.notes">{{ item.notes }}</div>
      </div>
    </template>
  </template>
  <div v-else>{{ lang === "nb" ? "Omfang er ikke angitt." : "No scope items recorded." }}</div>
</section>`,
    css: `.scope { padding: 5mm; border-radius: 2mm; border: 1px solid var(--d-border); font-family: var(--d-font-heading); }
h4 { margin: 0 0 3mm; }
.counts { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2mm; color: var(--d-muted); }
strong { font-size: 1.65em; color: var(--d-heading); margin-right: 2mm; }
.counts div:first-child strong { color: var(--d-primary); }
.track { margin-top: 2mm; background: var(--d-border); border-radius: 2mm; overflow: hidden; }
.track div { height: 2.5mm; background: var(--d-primary); }
.item { margin-top: 4mm; color: var(--d-muted); font-size: 0.9em; }
.item span { font-family: var(--d-font-mono); color: var(--d-heading); overflow-wrap: anywhere; }`,
  },
  {
    id: "handover-note",
    name: "handover-note",
    label: "Handover note",
    description: "Give a follow-up action an owner and a due date.",
    icon: "milestone",
    inline: false,
    args: [
      { key: "action", label: "Action", kind: "textarea", default: "", help: "Leave blank to use the suggested next step." },
      { key: "owner", label: "Owner", kind: "text", default: "", help: "Defaults to the engagement lead." },
      { key: "due", label: "Due date", kind: "date", help: "Optional" },
      { key: "complete", label: "Completed", kind: "boolean", default: false },
    ],
    template: `<section class="note" :class="{ done: complete }">
  <div class="state">
    {{ complete ? (lang === "nb" ? "Fullført" : "Complete") : (lang === "nb" ? "Neste steg" : "Next step") }}
  </div>
  <div class="action">{{ action || (lang === "nb" ? "Avtal et oppfølgingsmøte med systemeierne." : "Schedule a follow-up with the system owners.") }}</div>
  <div class="details">
    <div v-if="owner || report.engagement.lead">
      {{ lang === "nb" ? "Ansvarlig" : "Owner" }} <strong>{{ owner || report.engagement.lead }}</strong>
    </div>
    <div v-if="due">
      {{ lang === "nb" ? "Frist" : "Due" }} <strong>{{ formatDate(due, "long") }}</strong>
    </div>
  </div>
</section>`,
    css: `.note { color: var(--d-primary); background: var(--d-surface); border-left: 1mm solid currentColor; border-radius: 1mm; padding: 4mm 5mm; font-family: var(--d-font-heading); }
.done { color: var(--d-success); }
.state { text-transform: uppercase; font-size: 0.8em; letter-spacing: 0.1em; font-weight: 700; }
.action { color: var(--d-heading); font-size: 1.18em; line-height: 1.4; font-weight: 600; margin-top: 2mm; white-space: pre-line; }
.details { display: flex; flex-wrap: wrap; gap: 1mm 5mm; font-size: 0.9em; color: var(--d-muted); }
.details div { padding-top: 3mm; }
strong { color: var(--d-heading); margin-left: 1mm; }`,
  },
];
