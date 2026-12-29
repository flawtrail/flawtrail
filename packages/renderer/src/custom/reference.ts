// Reference data for the component editor's help panel. Dependency-light on
// purpose (no compiler imports) so the settings bundle stays small.
import { HELPER_NAMES, METHOD_NAMES } from "./expr";
import { REPORT_STARTERS } from "./starters";

export const SCOPE_REFERENCE: { name: string; type: string; description: string }[] = [
  { name: "props / <name>", type: "{ [key]: value }", description: "The component's properties with defaults applied. Typed: numbers are numbers, rows are lists. Each prop is also available by its bare name." },
  { name: "doc", type: "{ title, subtitle, reference, version, date, author, customer, status, statusLabel, language, label }", description: "The report. date is an ISO string — use formatDate(). customer is who it is made for, empty when that is nobody else. status is draft or final." },
  { name: "fields", type: "{ [key]: string }", description: "Custom fields, formatted for display." },
  { name: "fieldValues", type: "{ [key]: value }", description: "Custom fields, raw values." },
  { name: "theme", type: "{ company, primary, accent, heading, text, muted, surface, border, palette, info, success, warning, danger, severity }", description: "Colours from the report theme (hex strings); severity holds one colour per rating. Prefer the CSS variables var(--d-primary), var(--d-sev-high) etc. in your CSS." },
  { name: "report", type: "{ engagement, team, systems, scope, sla, findings, attackPaths, plugins }", description: "The engagement's data. findings: [{ ref, number, title, href, severity, cvssScore, cvssVector, cwe, owasp, system, affected, status, retest, fields, plugins }] — classification and status only, no write-ups. href links to the finding in the report. fields holds what the report theme asks for on each finding, by key. plugins, on the report and on each finding, holds what plugins stored for reports: plugins.attack?.techniques, and plugins[\"other-plugin\"]?.key when the id has a dash. engagement: { code, title, type, startDate, endDate, vendor, lead }. team: [{ name, role, organisation, agent }], people first; agent is true for the AI agents, who are only there when the engagement shows them. systems: [{ key, name, criticality, owner }]. scope: [{ kind, value, notes, inScope, system }]. attackPaths: [{ title, severity, outcome, steps: [{ title, text, ref, severity }] }], with the finding behind each step. sla: days to fix by severity." },
  { name: "today", type: "string", description: "Render time (ISO)." },
  { name: "output", type: "{ format }", description: 'What is being made: output.format is "pdf", also in previews, or "docx" for Word.' },
  { name: "lang", type: "string", description: 'The language of the report, as its code: "en", "nb".' },
];

export const TEMPLATE_REFERENCE = {
  directives: [
    { syntax: "{{ expr }}", description: "Escaped text" },
    { syntax: ':attr="expr" / v-bind:attr', description: "Bound attribute; :class and :style take a string, object or array" },
    { syntax: "v-if / v-else-if / v-else", description: "Conditional rendering" },
    { syntax: 'v-for="item in list"', description: "Also (item, i) in list, n in 5, (value, key) in object. At most 1000 iterations" },
    { syntax: 'v-show="expr"', description: "Adds display:none when false" },
    { syntax: 'v-text="expr"', description: "Element text content" },
    { syntax: "<template v-if / v-for>", description: "Group without a wrapper element" },
    { syntax: "<div data-flow>", description: "On the outermost element: may break across pages. Without it the component stays in one piece. A table breaks between its rows inside <div class=\"sk-table-wrap\">" },
    { syntax: '<metric label="Revenue" :value="props.total" />', description: "Other components as tags; static and :bound attributes become their props" },
  ],
  helpers: [
    { syntax: 'formatDate(d, "long" | "short" | "iso")', description: "17 December 2026, 17.12.2026, 2026-12-17 (in the document language)" },
    { syntax: "formatNumber(n, digits)", description: "Grouped digits in the document language: 1 284,5" },
    { syntax: "percent(part, whole, digits)", description: "percent(3, 4) is 75 %; percent(0.75) is 75 %" },
    { syntax: "t(key, fallback)", description: "Document label in the document language, such as t('date'). With values: t('countFindings', { count: 3 }) is 3 findings" },
    { syntax: "upper(s) / lower(s) / string(v)", description: "Text helpers" },
    { syntax: "count(list, x => …) / sum(list, x => …)", description: "Count matching items, sum values" },
    { syntax: "round(n, digits) / floor(n) / ceil(n) / abs(n) / min(a, b, …) / max(a, b, …)", description: "Number helpers" },
    { syntax: "number(v, fallback) / int(v, fallback) / bool(v)", description: "Convert values" },
    { syntax: "keys(obj)", description: "Own keys of an object" },
    { syntax: 'groupBy(list, "key" or x => …)', description: "[{ key, items }], in the order they come: groupBy(report.findings, \"system\")" },
    { syntax: "severityCounts(findings)", description: "For a list of findings, one for each severity, critical first: { severity, label, count, share, from, to, color, onColor }. share is from 0 to 1, and arc(50, 50, 40, x.from, x.to, 28) is its piece of a ring" },
    { syntax: 'builtin("severity-summary", { show: "open" })', description: "What a built-in component works out with these properties, to draw it another way" },
    { syntax: "arc(cx, cy, r, from, to, inner)", description: "The d of an SVG path: a piece of a ring, from and to in turns, clockwise from the top. arc(50, 50, 40, 0, 0.25, 28) is the first quarter. Without inner it is a slice; a whole turn works too" },
    { syntax: "point(cx, cy, r, share)", description: "{ x, y } of the point on a circle that is so much of a turn from the top" },
    { syntax: "sin(x) / cos(x) / PI / clamp(min, value, max)", description: "For drawing. Angles are in radians: a whole turn is 2 * PI" },
    { syntax: "mix(hex, hex, amount)", description: "So much of the way from one colour to another, 0 to 1: a tint or a shade" },
    { syntax: "onColor(hex)", description: "White or near-black, whichever reads best on the colour" },
    { syntax: "readable(hex, background, contrast = 4.5)", description: "The colour, or the nearest shade of it that text can be read in on the background" },
    { syntax: "contrast(hex, hex)", description: "The contrast between two colours, from 1 to 21. Text needs 4.5, large text 3" },
    { syntax: "fitSize(text, width, largest, smallest)", description: "The largest font size that gets a text into the width, both in the same unit. An estimate, because no font is measured: leave some room" },
    { syntax: "letters(text)", description: "A list of the letters as people count them, with their accents" },
  ],
  methods: METHOD_NAMES,
  helperNames: HELPER_NAMES,
  notAllowed: [
    "@event / v-on, v-model, v-slot, v-html, is, unknown directives",
    "<script>, <style>, <iframe>, <object>, <embed>, <link>, <meta>, <base>, forms and inputs",
    "on* attributes, javascript: / data: URLs (data:image/ is allowed on <img src>)",
    "images, fonts and CSS url(…) from other sites (upload the file instead)",
    "new, assignment, ++ / --, regex literals, this, globals (window, document, …)",
    "__proto__, prototype, constructor and keys starting with __",
    "calling anything except the helpers and methods listed",
  ],
} as const;

export interface StarterExample {
  icon: string;
  id: string;
  label: string;
  name: string;
  description: string;
  inline: boolean;
  args: unknown[];
  template: string;
  css: string;
}

export const STARTER_EXAMPLES: StarterExample[] = [
  {
    id: "findings-by-system",
    icon: "table",
    label: "Findings by system",
    name: "findings-by-system",
    description: "One row per system with its findings counted by severity.",
    inline: false,
    args: [
      { key: "title", label: "Title", kind: "text", default: "" },
      { key: "includeInfo", label: "Count informational findings", kind: "boolean", default: false },
    ],
    template: `<section>
  <h4 v-if="title" class="title">{{ title }}</h4>
  <table>
    <thead>
      <tr>
        <th>{{ t("system") }}</th>
        <th v-for="s in (includeInfo ? ['critical', 'high', 'medium', 'low', 'info'] : ['critical', 'high', 'medium', 'low'])" class="num">{{ t(s) }}</th>
        <th class="num">{{ t("total") }}</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="sys in report.systems">
        <td>{{ sys.name }}</td>
        <td v-for="s in (includeInfo ? ['critical', 'high', 'medium', 'low', 'info'] : ['critical', 'high', 'medium', 'low'])" class="num" :class="'sev-' + s">
          {{ count(report.findings, f => f.system === sys.name && f.severity === s) || "–" }}
        </td>
        <td class="num total">{{ count(report.findings, f => f.system === sys.name && (includeInfo || f.severity !== "info")) }}</td>
      </tr>
    </tbody>
  </table>
</section>`,
    css: `.title { margin: 0 0 2mm; }
table { width: 100%; table-layout: auto; border-collapse: collapse; font-family: var(--d-font-heading); font-size: var(--d-table-size); }
th { text-align: left; font-weight: 600; color: var(--d-muted); padding: 1.4mm 2mm 1.4mm 0; border-bottom: 0.75pt solid var(--d-heading); }
td { padding: 1.6mm 2mm 1.6mm 0; border-bottom: 0.5pt solid var(--d-border); }
.num { text-align: right; font-variant-numeric: tabular-nums; width: 1%; white-space: nowrap; }
.total { font-weight: 650; color: var(--d-heading); }
.sev-critical { color: var(--d-sev-critical); font-weight: 650; }
.sev-high { color: var(--d-sev-high); font-weight: 650; }`,
  },
  {
    id: "finding-count",
    icon: "hash",
    label: "Finding count",
    name: "finding-count",
    description: "Inline: how many findings of a severity the report has, as a number in the sentence.",
    inline: true,
    args: [
      {
        key: "severity",
        label: "Severity",
        kind: "select",
        default: "all",
        options: [
          { label: "All findings", value: "all" },
          { label: "Critical", value: "critical" },
          { label: "High", value: "high" },
          { label: "Medium", value: "medium" },
          { label: "Low", value: "low" },
          { label: "Informational", value: "info" },
        ],
      },
      { key: "openOnly", label: "Only findings still open", kind: "boolean", default: false },
    ],
    template: `<span class="n">{{ count(report.findings, f => (severity === "all" || f.severity === severity) && (!openOnly || !["resolved", "risk_accepted", "false_positive"].includes(f.status))) }}</span>`,
    css: `.n { font-variant-numeric: tabular-nums; }`,
  },
  ...REPORT_STARTERS,
];
