import { THEME_CODE_FORMAT, THEME_SECTIONS, type ThemeCode } from "./theme-code";

// Theme code that ships with Flawtrail. STANDARD_THEME_CODE is the built-in
// layout written as templates: "Write as code" starts from it, and a test
// keeps its output identical to the built-in components. ASSURANCE_THEME_CODE
// is a layout of its own, offered as a preset.

/** One of the things a theme asks for on a finding, in a template that loops over finding.asked. */
export const ASKED_VALUE = `<a v-if="x.url" :href="x.url">{{ x.text }}</a><template v-else>{{ x.text }}</template>`;

const EVIDENCE = `<template v-for="e in finding.evidence">
  <figure v-if="e.image" class="sk-figure sk-c-evidence-img" data-align="center">
    <img :src="e.image" :alt="e.caption" decoding="sync" />
    <figcaption v-if="e.caption">{{ e.caption }}</figcaption>
  </figure>
  <div v-else class="sk-c-evidence" :data-kind="e.kind">
    <p v-if="e.caption" class="sk-c-evidence-caption" data-keep>{{ e.caption }}</p>
    <template v-if="e.kind === 'http'">
      <template v-if="e.request">
        <p class="sk-c-evidence-label" data-keep>{{ t("request") }}</p>
        <pre class="sk-c-raw"><code class="hljs"><report-code language="http" :content="e.request" /></code></pre>
      </template>
      <template v-if="e.response">
        <p class="sk-c-evidence-label" data-keep>{{ t("response") }}</p>
        <pre class="sk-c-raw"><code class="hljs"><report-code language="http" :content="e.response" /></code></pre>
      </template>
    </template>
    <template v-else-if="e.kind === 'text'">
      <pre v-if="e.body" class="sk-c-raw"><code>{{ e.body }}</code></pre>
    </template>
    <p v-else-if="e.body">{{ e.body }}</p>
  </div>
</template>
`;

/** The parts of a finding after its details table. */
const FINDING_PARTS = `  <template v-if="finding.description">
    <h4 class="sk-c-finding-h">{{ t("description") }}</h4>
    <report-rich :content="finding.description" />
  </template>
  <template v-if="finding.impact">
    <h4 class="sk-c-finding-h">{{ t("impact") }}</h4>
    <report-rich :content="finding.impact" />
  </template>
  <template v-if="finding.steps">
    <h4 class="sk-c-finding-h">{{ t("stepsToReproduce") }}</h4>
    <report-rich :content="finding.steps" />
  </template>
  <template v-if="finding.evidence.length">
    <h4 class="sk-c-finding-h">{{ t("evidence") }}</h4>
    <theme-evidence />
  </template>
  <template v-if="finding.recommendation">
    <h4 class="sk-c-finding-h">{{ t("recommendation") }}</h4>
    <report-rich :content="finding.recommendation" />
  </template>
  <template v-if="finding.references.length">
    <h4 class="sk-c-finding-h">{{ t("references") }}</h4>
    <ul class="sk-c-refs">
      <li v-for="r in finding.references">
        <a v-if="r.url" :href="r.url">{{ r.text }}</a>
        <template v-else>{{ r.text }}</template>
      </li>
    </ul>
  </template>
  <template v-if="finding.retest">
    <h4 class="sk-c-finding-h">{{ t("retest") }}</h4>
    <p class="sk-c-retest" :data-result="finding.retest.result">
      <strong>{{ t(finding.retest.passed ? "fixed" : "notFixed") }}.</strong> {{ t("retested") }}{{ finding.retest.dateText ? " " + finding.retest.dateText : "" }}{{ finding.retest.tester ? " " + t("by") + " " + finding.retest.tester : "" }}.
    </p>
    <report-rich :content="finding.retest.note" />
  </template>
`;

const TOC = `<div class="sk-toc-title" role="heading" aria-level="1">{{ t("contents") }}</div>
<ol class="sk-toc-list">
  <li v-for="e in toc" class="sk-toc-entry" :data-level="e.level">
    <a :href="e.href">
      <span v-if="e.number" class="sk-toc-num">{{ e.number }}</span>
      <span class="sk-toc-text">{{ e.title }}</span>
      <span class="sk-toc-leader" aria-hidden="true"></span>
      <span class="sk-toc-page" :data-for="e.id"></span>
    </a>
  </li>
</ol>
`;

/** One header or footer bar, from the texts under Header and footer. */
const chromeBar = (part: "header" | "footer") => `<div v-if="tokens.${part}.enabled" class="sk-chrome sk-page-${part}" :data-divider="string(tokens.${part}.divider)">
  <div v-for="slot in ['left', 'center', 'right']" :class="'sk-chrome-' + slot">
    <img v-if="slot === 'left' && tokens.${part}.showLogo && tokens.identity.logo" class="sk-chrome-logo" :src="tokens.identity.logo" alt="" />
    <template v-if="chrome(tokens.${part}[slot])">{{ slot === "left" && tokens.${part}.showLogo && tokens.identity.logo ? " " : "" }}{{ chrome(tokens.${part}[slot]) }}</template>
  </div>
</div>
`;

export const STANDARD_THEME_CODE: ThemeCode = {
  format: THEME_CODE_FORMAT,
  templates: {
    document: `<!-- The pages of the report, in order. -->
<theme-cover v-if="tokens.cover.enabled" />

<report-flow v-if="tokens.toc.enabled && toc.length" kind="toc">
  <theme-contents />
</report-flow>

<report-flow>
  <report-body />
</report-flow>
`,
    cover: `<report-page kind="cover" class="sk-cover" :data-layout="cover.layout">
  <template v-if="cover.layout === 'fullBleed'">
    <div v-if="cover.image" class="sk-cover-image" :style="{ backgroundImage: cssUrl(cover.image) }"></div>
    <div class="sk-cover-overlay"></div>
  </template>
  <div v-else-if="cover.layout === 'band'" class="sk-cover-band">
    <div v-if="cover.image" class="sk-cover-image" :style="{ backgroundImage: cssUrl(cover.image) }"></div>
  </div>
  <div v-else-if="cover.layout === 'split'" class="sk-cover-side">
    <div v-if="cover.image" class="sk-cover-image" :style="{ backgroundImage: cssUrl(cover.image) }"></div>
    <div class="sk-cover-side-logo">
      <img v-if="cover.logo" :src="cover.logo" alt="" class="sk-cover-logo" />
      <div v-else class="sk-cover-company" style="color: #fff">{{ tokens.identity.companyName }}</div>
    </div>
  </div>
  <div v-else-if="cover.image && cover.layout !== 'typographic'" class="sk-cover-image" :style="{ backgroundImage: cssUrl(cover.image) }"></div>

  <div class="sk-cover-inner">
    <theme-cover-logo v-if="cover.layout !== 'split' && tokens.cover.logoPosition.startsWith('top')" />
    <div class="sk-cover-body">
      <div v-if="['minimal', 'typographic', 'fullBleed'].includes(cover.layout)" class="sk-cover-rule"></div>
      <div class="sk-cover-title" role="heading" aria-level="1">{{ doc.title }}</div>
      <p v-if="tokens.cover.showSubtitle && doc.subtitle" class="sk-cover-subtitle">{{ doc.subtitle }}</p>
    </div>
    <dl v-if="cover.rows.length" class="sk-cover-meta">
      <div v-for="r in cover.rows">
        <dt>{{ r.label }}</dt>
        <dd>
          <span v-if="r.chip" class="sk-label-chip" :style="{ color: cover.label.color, background: cover.label.background }">{{ r.value }}</span>
          <template v-else>{{ r.value }}</template>
        </dd>
      </div>
    </dl>
    <theme-cover-logo v-if="cover.layout !== 'split' && !tokens.cover.logoPosition.startsWith('top')" gap="8mm" />
    <div v-if="tokens.cover.footerText" class="sk-cover-footer">{{ tokens.cover.footerText }}</div>
  </div>
</report-page>
`,
    "cover-logo": `<div class="sk-cover-logo-row" :data-pos="tokens.cover.logoPosition" :style="props.gap ? { marginTop: props.gap } : null">
  <img v-if="cover.logo" :src="cover.logo" alt="" class="sk-cover-logo" />
  <div v-else class="sk-cover-company">{{ tokens.identity.companyName }}</div>
</div>
`,
    contents: TOC,
    header: chromeBar("header"),
    footer: chromeBar("footer"),
    finding: `<div class="sk-c-finding" :data-sev="finding.severity">
  <div class="sk-table-wrap sk-c-finding-meta">
    <table class="sk-c-table">
      <tbody>
        <tr>
          <th>{{ t("severity") }}</th>
          <td><span class="sk-sev" :data-sev="finding.severity">{{ finding.severityLabel }}</span><span v-if="finding.ratingNote" class="sk-c-rating-note">{{ finding.ratingNote }}</span></td>
        </tr>
        <tr v-if="finding.cvss">
          <th>{{ t("cvss") }} {{ finding.cvss.version }}</th>
          <td>
            <span class="sk-c-score">{{ finding.cvss.scoreText }}</span>
            <span class="sk-c-vector">{{ finding.cvss.vector }}</span>
          </td>
        </tr>
        <tr v-if="finding.system">
          <th>{{ t("system") }}</th>
          <td>{{ finding.system }}</td>
        </tr>
        <tr v-if="finding.cwe">
          <th>{{ t("cwe") }}</th>
          <td>{{ finding.cwe }}</td>
        </tr>
        <tr v-if="finding.owasp">
          <th>{{ t("owasp") }}</th>
          <td>{{ finding.owasp }}</td>
        </tr>
        <tr v-if="finding.affected.length">
          <th>{{ t("affected") }}</th>
          <td>
            <span v-for="a in finding.affected" class="sk-c-mono">{{ a }}</span>
          </td>
        </tr>
        <tr v-for="x in finding.asked">
          <th>{{ x.label }}</th>
          <td>${ASKED_VALUE}</td>
        </tr>
        <tr v-if="finding.status">
          <th>{{ t("status") }}</th>
          <td>{{ finding.statusLabel }}</td>
        </tr>
      </tbody>
    </table>
  </div>
${FINDING_PARTS}</div>
`,
    evidence: EVIDENCE,
  },
  styles: `/* Rules here apply to this theme's reports only, on top of the standard
   document styles. Use a setting's value with double braces, and the theme's
   colours as var(--d-primary), var(--d-accent), var(--d-sev-high) and so on. */
`,
  settings: { groups: THEME_SECTIONS.map((builtin) => ({ builtin })) },
};

export const ASSURANCE_THEME_CODE: ThemeCode = {
  format: THEME_CODE_FORMAT,
  templates: {
    document: `<theme-cover />

<report-flow v-if="s.contents && toc.length" kind="toc">
  <theme-contents />
</report-flow>

<report-flow>
  <report-body />
</report-flow>

<report-page v-if="s.contactPage">
  <theme-contact />
</report-page>
`,
    cover: `<report-page kind="cover" class="as-cover" :data-tone="s.coverTone">
  <div class="as-cover-top">
    <img v-if="s.coverTone === 'colour' && tokens.identity.logoInverse" :src="tokens.identity.logoInverse" alt="" class="as-logo" />
    <img v-else-if="s.coverTone !== 'colour' && tokens.identity.logo" :src="tokens.identity.logo" alt="" class="as-logo" />
    <strong v-else>{{ tokens.identity.companyName }}</strong>
    <span v-if="doc.label" class="as-label">{{ doc.label }}</span>
  </div>

  <div class="as-cover-title">
    <h1>{{ doc.title }}</h1>
    <p v-if="doc.subtitle">{{ doc.subtitle }}</p>
  </div>

  <theme-severity-strip v-if="s.coverFindings && findings.length" />

  <dl class="as-cover-meta">
    <div v-for="r in cover.rows.filter(x => !x.chip)">
      <dt>{{ r.label }}</dt>
      <dd>{{ r.value }}</dd>
    </div>
  </dl>
</report-page>
`,
    "severity-strip": `<div class="as-strip">
  <div v-for="level in ['critical', 'high', 'medium', 'low', 'info']" :data-sev="level" :data-none="string(count(findings, f => f.severity === level) === 0)">
    <strong>{{ count(findings, f => f.severity === level) }}</strong>
    <span>{{ t(level) }}</span>
  </div>
</div>
`,
    contents: TOC,
    contact: `<div class="sk-page-body as-contact">
  <h1>{{ s.contactTitle }}</h1>
  <p class="as-contact-text">{{ s.contactText }}</p>
  <table v-if="report.team.length">
    <tbody>
      <tr v-for="p in report.team">
        <th>{{ p.name }}</th>
        <td>{{ p.role }}</td>
        <td>{{ p.organisation }}</td>
      </tr>
    </tbody>
  </table>
  <p v-if="s.contactEmail" class="as-contact-email"><a :href="'mailto:' + s.contactEmail">{{ s.contactEmail }}</a></p>
</div>
`,
    background: `<!-- The accent bar: one strip per chosen edge. -->
<template v-if="page.kind !== 'cover'">
  <div v-for="side in s.edge" class="as-edge" :data-side="side"></div>
</template>
`,
    header: `<div class="sk-chrome sk-page-header as-header">
  <span>{{ doc.reference }}</span>
  <span></span>
  <span>{{ doc.title }}</span>
</div>
`,
    footer: `<div class="sk-chrome sk-page-footer as-footer">
  <span>{{ tokens.identity.companyName }}</span>
  <span>{{ doc.label }}</span>
  <span class="as-page">{{ page.number }} / {{ page.total }}</span>
</div>
`,
    finding: `<div class="as-finding" :data-sev="finding.severity">
  <div class="as-finding-head" data-atom>
    <div class="as-rating">
      <strong>{{ finding.cvss ? finding.cvss.scoreText : finding.severityLabel }}</strong>
      <span v-if="finding.cvss">{{ finding.severityLabel }}</span>
    </div>
    <dl>
      <div v-if="finding.ratingNote" class="as-wide"><dt>{{ t("rating") }}</dt><dd>{{ finding.ratingNote }}</dd></div>
      <div v-if="finding.system"><dt>{{ t("system") }}</dt><dd>{{ finding.system }}</dd></div>
      <div v-if="finding.status"><dt>{{ t("status") }}</dt><dd>{{ finding.statusLabel }}</dd></div>
      <div v-if="finding.cwe"><dt>{{ t("cwe") }}</dt><dd>{{ finding.cwe }}</dd></div>
      <div v-if="finding.owasp"><dt>{{ t("owasp") }}</dt><dd>{{ finding.owasp }}</dd></div>
      <div v-for="x in finding.asked" :class="x.text.length > 32 ? 'as-wide' : ''"><dt>{{ x.label }}</dt><dd>${ASKED_VALUE}</dd></div>
      <div v-if="finding.affected.length" class="as-wide"><dt>{{ t("affected") }}</dt><dd class="as-mono">{{ finding.affected.join(", ") }}</dd></div>
      <div v-if="finding.cvss && s.showVector" class="as-wide"><dt>{{ t("cvss") }} {{ finding.cvss.version }}</dt><dd class="as-mono">{{ finding.cvss.vector }}</dd></div>
    </dl>
  </div>
${FINDING_PARTS}</div>
`,
    evidence: EVIDENCE,
  },
  styles: `.as-cover {
  display: flex;
  flex-direction: column;
  padding: 20mm 20mm 18mm;
  font-family: var(--d-font-heading);
  color: var(--d-heading);
  background: var(--d-bg);
}
.as-cover[data-tone="colour"] {
  color: {{ onColor(tokens.colors.primary) }};
  background: var(--d-primary);
}
.as-cover-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10mm;
  min-height: var(--d-logo-h);
  font-size: 11pt;
}
.as-logo { height: var(--d-logo-h); max-width: 70mm; object-fit: contain; object-position: left center; }
.as-label { padding: 1mm 2.5mm; border: 0.75pt solid currentColor; font-size: 8.5pt; font-weight: 600; }
.as-cover-title { margin-top: auto; }
.as-cover-title h1 {
  margin: 0;
  font-size: {{ s.titleSize }}pt;
  font-weight: 700;
  line-height: 1;
  letter-spacing: -0.025em;
  text-wrap: balance;
}
.as-cover-title p { margin: 5mm 0 0; font-size: {{ round(s.titleSize * 0.36, 1) }}pt; line-height: 1.3; text-wrap: pretty; }

.as-strip { display: grid; grid-template-columns: repeat(5, 1fr); gap: 1.5mm; margin-top: 14mm; }
.as-strip > div { display: flex; flex-direction: column; gap: 5mm; padding: 3mm; }
.as-strip strong { font-size: 22pt; font-weight: 650; line-height: 1; font-variant-numeric: tabular-nums; }
.as-strip span { font-size: 8.5pt; font-weight: 550; line-height: 1.2; }
{{#each ["critical", "high", "medium", "low", "info"] as level}}
.as-strip > [data-sev="{{ level }}"] { background: var(--d-sev-{{ level }}); color: var(--d-sev-{{ level }}-on); }
.as-finding[data-sev="{{ level }}"] .as-rating { background: var(--d-sev-{{ level }}); color: var(--d-sev-{{ level }}-on); }
{{/each}}
.as-strip > [data-none="true"] { background: none; color: inherit; box-shadow: inset 0 0 0 0.75pt currentColor; opacity: 0.55; }

.as-cover-meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(32mm, 1fr)); gap: 5mm 8mm; margin: 12mm 0 0; font-size: 9pt; line-height: 1.35; }
.as-cover-meta dt { opacity: 0.75; }
.as-cover-meta dd { margin: 0.6mm 0 0; font-weight: 600; }

.as-footer .as-page { text-align: right; font-weight: 650; color: var(--d-heading); font-variant-numeric: tabular-nums; }
.as-footer > :nth-child(2) { text-align: center; }
.as-header > :last-child { text-align: right; }

.as-edge { position: absolute; inset: 0; background: var(--d-accent); }
.as-edge[data-side="left"] { right: auto; width: 3mm; }
.as-edge[data-side="right"] { left: auto; width: 3mm; }
.as-edge[data-side="top"] { bottom: auto; height: 3mm; }
.as-edge[data-side="bottom"] { top: auto; height: 3mm; }

.as-finding-head {
  display: grid;
  grid-template-columns: 26mm 1fr;
  margin: 0 0 5mm;
  background: var(--d-surface);
  font-family: var(--d-font-heading);
}
.as-rating { display: flex; flex-direction: column; justify-content: space-between; gap: 3mm; padding: 3mm; }
.as-rating strong { font-size: 20pt; font-weight: 650; line-height: 1; overflow-wrap: anywhere; }
.as-rating strong:only-child { font-size: 8.5pt; line-height: 1.2; }
.as-rating span { font-size: 9pt; font-weight: 600; line-height: 1.2; }
.as-finding-head dl { display: grid; grid-template-columns: 1fr 1fr; align-content: start; gap: 2.5mm 6mm; margin: 0; padding: 3mm 4mm; font-size: 9pt; line-height: 1.35; }
.as-finding-head dt { color: var(--d-muted); font-size: 8pt; }
.as-finding-head dd { margin: 0; color: var(--d-heading); overflow-wrap: anywhere; }
.as-finding-head .as-wide { grid-column: 1 / -1; }
.as-mono { font-family: var(--d-font-mono); font-size: 8pt; }

.as-contact { font-family: var(--d-font-heading); color: var(--d-text); }
.as-contact h1 { margin: 0 0 6mm; font-size: 22pt; font-weight: 700; line-height: 1.15; color: var(--d-heading); }
.as-contact-text { max-width: 120mm; margin: 0 0 10mm; white-space: pre-line; }
.as-contact table { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
.as-contact th, .as-contact td { padding: 2.2mm 4mm 2.2mm 0; border-bottom: 0.5pt solid var(--d-border); text-align: left; vertical-align: top; }
.as-contact-email { margin: 8mm 0 0; }
.as-contact-email a { color: var(--d-link); }
`,
  settings: {
    groups: [
      {
        section: "Brand",
        title: "Identity",
        icon: "stamp",
        description: "Shown on the cover, in the footer and on the contact page.",
        fields: [{ token: "identity.companyName" }, { token: "identity.logo" }, { token: "identity.logoInverse" }, { token: "identity.logoHeight" }],
      },
      { section: "Brand", title: "Colours", fields: [{ token: "colors.primary" }, { token: "colors.accent" }, { token: "colors.heading" }, { token: "colors.link" }] },
      {
        title: "Cover",
        icon: "book-open",
        fields: [
          { key: "coverTone", label: "Background", type: "select", default: "colour", options: [{ label: "Primary colour", value: "colour" }, { label: "Paper", value: "paper" }] },
          { key: "titleSize", label: "Title size", type: "number", default: 46, min: 24, max: 72, unit: "pt" },
          { key: "coverFindings", label: "Findings by severity on the cover", type: "boolean", default: true, help: "Turn it off when the cover may be seen by people who shouldn't know the result." },
        ],
      },
      {
        title: "Pages",
        icon: "panel-top",
        fields: [
          { key: "contents", label: "Table of contents", type: "boolean", default: true },
          { key: "edge", label: "Accent bar", type: "sides", default: "left", help: "Along these edges of every page after the cover." },
          { key: "showVector", label: "CVSS vector on findings", type: "boolean", default: true },
        ],
      },
      {
        title: "Contact page",
        icon: "mail",
        description: "The last page of the report.",
        fields: [
          { key: "contactPage", label: "Add a contact page", type: "boolean", default: true },
          { key: "contactTitle", label: "Heading", type: "text", default: "Questions about this report" },
          { key: "contactText", label: "Text", type: "textarea", default: "The people below ran the test and can explain any finding, help plan a fix, or arrange a retest." },
          { key: "contactEmail", label: "Email address", type: "text", default: "" },
        ],
      },
      { builtin: "type" },
      { builtin: "severity" },
      { builtin: "tables" },
      { builtin: "watermark" },
      { builtin: "labels" },
    ],
  },
};
