import { THEME_CODE_FORMAT, THEME_SECTIONS, type ThemeCode } from "./theme-code";

// The built-in layout written as templates: "Write as code" starts from it, and
// a test keeps its output identical to the built-in components. The themes that
// come with Flawtrail are in themes/, each in a folder of its own.

/** One of the things a theme asks for on a finding, in a template that loops over finding.asked. */
const ASKED_VALUE = `<a v-if="x.url" :href="x.url">{{ x.text }}</a><template v-else>{{ x.text }}</template>`;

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
