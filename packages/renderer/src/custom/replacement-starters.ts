// Where somebody starts who draws a built-in component another way: a template
// that says what that one says, with everything it can use written out in it.
// They don't have to look like the built-in ones, only to be easy to change.

interface Starter {
  template: string;
  css: string;
}

const TABLE = `table { width: 100%; border-collapse: collapse; font-size: 0.92em; }
th { text-align: left; color: var(--d-heading); border-bottom: 1px solid var(--d-primary); padding: 1.5mm 3mm 1.5mm 0; }
td { vertical-align: top; border-bottom: 1px solid var(--d-border); padding: 1.5mm 3mm 1.5mm 0; overflow-wrap: anywhere; }`;
const CHIP = `.sev { display: inline-block; border-radius: 1mm; padding: 0.3mm 2mm; font-size: 0.85em; font-weight: 600; }`;
const EMPTY = `.empty { color: var(--d-muted); }`;
const FIGURE = `.label { color: var(--d-muted); font-size: 0.85em; }
.value { color: var(--d-heading); font-family: var(--d-font-heading); font-size: 1.9em; font-weight: 600; line-height: 1.2; }`;
const css = (...parts: string[]) => parts.join("\n");

export const REPLACEMENT_STARTERS: Readonly<Record<string, Starter>> = {
  "severity-summary": {
    template: `<div class="figures">
  <div v-for="f in component.figures" :class="{ none: !f.count }" :style="{ borderColor: f.color }">
    <strong>{{ f.count }}</strong>
    <span>{{ f.label }}</span>
  </div>
  <div>
    <strong>{{ component.total }}</strong>
    <span>{{ t("total") }}</span>
  </div>
</div>
<div v-if="component.bar" class="bar" role="img" :aria-label="component.summary">
  <i v-for="f in component.figures.filter(f => f.count)" :style="{ width: (100 * f.share) + '%', background: f.color }"></i>
</div>`,
    css: `.figures { display: flex; gap: 4mm; }
.figures div { flex: 1; border-top: 0.8mm solid var(--d-border); padding-top: 2mm; }
.none { opacity: 0.5; }
strong { display: block; color: var(--d-heading); font-family: var(--d-font-heading); font-size: 1.8em; line-height: 1.1; }
span { color: var(--d-muted); font-size: 0.85em; }
.bar { display: flex; height: 2mm; margin-top: 4mm; }
.bar i { display: block; }`,
  },

  "findings-table": {
    template: `<table>
  <thead>
    <tr>
      <th v-for="c in component.columns" :style="{ width: c.width + '%' }">{{ c.label }}</th>
    </tr>
  </thead>
  <tbody>
    <tr v-for="f in component.findings">
      <td v-for="c in component.columns">
        <a v-if="c.key === 'title'" :href="f.href">{{ f.title }}</a>
        <span v-else-if="c.key === 'severity'" class="sev" :style="{ background: f.color, color: f.onColor }">{{ f.severityLabel }}</span>
        <template v-else-if="c.key === 'cvss'">{{ f.cvss ? f.cvss.scoreText : "–" }}</template>
        <template v-else-if="c.key === 'status'">{{ f.statusLabel }}</template>
        <template v-else>{{ f[c.key] }}</template>
      </td>
    </tr>
    <tr v-if="!component.findings.length">
      <td class="empty" :colspan="component.columns.length">{{ t("noFindings") }}</td>
    </tr>
  </tbody>
</table>`,
    css: css(TABLE, CHIP, EMPTY),
  },

  "attack-path": {
    template: `<ol v-if="component.steps.length">
  <li v-for="step in component.steps">
    <strong>{{ step.title }}</strong>
    <p v-if="step.finding">
      <span class="sev" :style="{ background: step.finding.color, color: step.finding.onColor }">{{ step.finding.severityLabel }}</span>
      <a :href="step.finding.href">{{ step.finding.ref }} {{ step.finding.title }}</a>
    </p>
    <p v-if="step.text">{{ step.text }}</p>
  </li>
</ol>
<div v-if="component.outcome" class="outcome" :style="{ borderColor: component.color }">
  <strong>{{ component.outcome }}</strong>
  <p>
    <span class="sev" :style="{ background: component.color, color: component.onColor }">{{ component.severityLabel }}</span>
    {{ t("asAWhole") }}
  </p>
</div>
<p v-if="!component.steps.length && !component.outcome" class="empty">{{ t("noAttackPaths") }}</p>`,
    css: css(`ol { margin: 0; padding-left: 6mm; }
li { margin-bottom: 4mm; }
p { margin: 1mm 0 0; }
.outcome { border-left: 1mm solid; padding: 1mm 0 1mm 5mm; }`, CHIP, EMPTY),
  },

  "scope-table": {
    template: `<table>
  <thead>
    <tr>
      <th v-for="c in component.columns" :style="{ width: c.width + '%' }">{{ c.label }}</th>
    </tr>
  </thead>
  <tbody>
    <tr v-if="component.outOfScope.length">
      <th :colspan="component.columns.length">{{ t("inScope") }}</th>
    </tr>
    <tr v-for="item in component.inScope">
      <td v-for="c in component.columns" :class="c.key">{{ item[c.key] }}</td>
    </tr>
  </tbody>
  <tbody v-if="component.outOfScope.length">
    <tr>
      <th :colspan="component.columns.length">{{ t("outOfScope") }}</th>
    </tr>
    <tr v-for="item in component.outOfScope" class="out">
      <td v-for="c in component.columns" :class="c.key">{{ item[c.key] }}</td>
    </tr>
  </tbody>
</table>
<p v-if="!component.inScope.length && !component.outOfScope.length" class="empty">{{ t("noData") }}</p>`,
    css: css(TABLE, `.value { font-family: var(--d-font-mono); font-size: 0.9em; }
.out { color: var(--d-muted); }`, EMPTY),
  },

  "activity-log": {
    template: `<table>
  <thead>
    <tr>
      <th v-for="c in component.columns" :style="{ width: c.width + '%' }">{{ c.label }}</th>
    </tr>
  </thead>
  <tbody v-for="day in component.days">
    <tr>
      <th :colspan="component.columns.length">{{ day.date }}</th>
    </tr>
    <tr v-for="entry in day.entries">
      <td v-for="c in component.columns">
        <template v-if="c.key === 'activity'">
          {{ entry.tool }}
          <small v-if="entry.command">{{ entry.command }}</small>
        </template>
        <template v-else-if="c.key === 'target'">
          {{ entry.target }}
          <small v-if="entry.source">{{ entry.source }}</small>
        </template>
        <template v-else>{{ entry[c.key] }}</template>
      </td>
    </tr>
  </tbody>
</table>
<p v-if="!component.days.length" class="empty">{{ t("noData") }}</p>
<p v-else class="empty">{{ component.notes.join(" ") }}</p>`,
    css: css(TABLE, `small { display: block; color: var(--d-muted); }`, EMPTY),
  },

  "severity-scale": {
    template: `<table>
  <thead>
    <tr>
      <th v-for="c in component.columns" :style="{ width: c.width + '%' }">{{ c.label }}</th>
    </tr>
  </thead>
  <tbody>
    <tr v-for="r in component.ratings">
      <td v-for="c in component.columns">
        <span v-if="c.key === 'rating'" class="sev" :style="{ background: r.color, color: r.onColor }">{{ r.label }}</span>
        <template v-else-if="c.key === 'cvss'">{{ r.range }}</template>
        <template v-else>{{ r[c.key] }}</template>
      </td>
    </tr>
  </tbody>
</table>`,
    css: css(TABLE, CHIP),
  },

  metric: {
    template: `<div :class="component.size">
  <div class="label">{{ component.label }}</div>
  <div class="value">{{ component.value }} <small v-if="component.unit">{{ component.unit }}</small></div>
  <div v-if="component.delta" :style="{ color: component.color }">{{ component.arrow }} {{ component.delta }}</div>
  <div v-if="component.note" class="label">{{ component.note }}</div>
</div>`,
    css: css(FIGURE, `.lg .value { font-size: 2.8em; }
small { font-size: 0.6em; }`),
  },

  "metric-row": {
    template: `<div class="row">
  <div v-for="m in component.metrics">
    <div class="label">{{ m.label }}</div>
    <div class="value">{{ m.value }} <small v-if="m.unit">{{ m.unit }}</small></div>
    <div v-if="m.delta" :style="{ color: m.color }">{{ m.arrow }} {{ m.delta }}</div>
  </div>
</div>`,
    css: css(`.row { display: flex; gap: 6mm; }
.row > div { flex: 1; min-width: 0; border-top: 1px solid var(--d-border); padding-top: 2mm; }`, FIGURE, `small { font-size: 0.6em; }`),
  },

  status: {
    template: `<span :class="component.variant" :style="{ borderColor: component.color }"><i :style="{ background: component.color }"></i>{{ component.text }}</span>`,
    css: `i { display: inline-block; width: 0.6em; height: 0.6em; border-radius: 50%; margin-right: 0.4em; }
.pill { border: 1px solid; border-radius: 1em; padding: 0 0.6em; }`,
  },

  progress: {
    template: `<div class="head">
  <strong>{{ component.label }}</strong>
  <span v-if="component.text">{{ component.text }}</span>
</div>
<div class="track">
  <div class="done" :style="{ width: (100 * component.share) + '%', background: component.color }"></div>
  <div v-if="component.targetShare !== null" class="target" :style="{ left: (100 * component.targetShare) + '%' }"></div>
</div>
<p v-if="component.note">{{ component.note }}</p>`,
    css: `.head { display: flex; justify-content: space-between; margin-bottom: 1.5mm; }
.track { position: relative; height: 2.5mm; background: var(--d-border); }
.done { height: 100%; }
.target { position: absolute; top: -1mm; bottom: -1mm; width: 0.5mm; background: var(--d-heading); }
p { color: var(--d-muted); font-size: 0.85em; margin: 1.5mm 0 0; }`,
  },

  chart: {
    template: `<figure>
  <figcaption v-if="component.title">{{ component.title }} <span v-if="component.unit">{{ component.unit }}</span></figcaption>
  <p v-if="!component.points.length" class="note">{{ t("noData") }}</p>
  <div v-for="p in component.points" class="point">
    <span>{{ p.label }}</span>
    <div>
      <i v-if="p.value !== null" :style="{ width: (100 * abs(p.value) / max(component.type === 'gauge' ? component.max : component.highest, abs(component.lowest), 1)) + '%', background: component.series[0].color }"></i>
      <i v-if="component.series.length > 1 && p.value2 !== null" :style="{ width: (100 * abs(p.value2) / max(component.highest, abs(component.lowest), 1)) + '%', background: component.series[1].color }"></i>
    </div>
    <b v-if="component.showValues">{{ p.value === null ? "" : formatNumber(p.value) }}</b>
  </div>
  <p v-if="component.series.length > 1" class="note">
    <span v-for="s in component.series" class="key"><i :style="{ background: s.color }"></i>{{ s.name }}</span>
  </p>
  <p v-if="component.caption" class="note">{{ component.caption }}</p>
</figure>`,
    css: `figure { margin: 0; }
figcaption { color: var(--d-heading); font-weight: 600; margin-bottom: 2mm; }
figcaption span, .note { color: var(--d-muted); font-size: 0.85em; font-weight: 400; }
.point { display: grid; grid-template-columns: 30% 1fr 12%; gap: 3mm; align-items: center; padding: 0.8mm 0; }
.point div { min-width: 0; }
.point i { display: block; height: 2.5mm; max-width: 100%; margin: 0.5mm 0; }
.key { margin-right: 5mm; }
.key i { display: inline-block; width: 2.5mm; height: 2.5mm; margin-right: 1.5mm; }`,
  },

  timeline: {
    template: `<ol>
  <li v-for="item in component.items" :class="item.state">
    <span class="date">{{ item.date }}</span>
    <i :style="{ borderColor: item.color, background: item.state === 'done' ? item.color : 'transparent' }"></i>
    <div>
      <strong>{{ item.title }}</strong>
      <p v-if="item.detail">{{ item.detail }}</p>
    </div>
  </li>
</ol>
<p v-if="!component.items.length">{{ t("noData") }}</p>`,
    css: `ol { list-style: none; margin: 0; padding: 0; }
li { display: grid; grid-template-columns: 28mm 3mm 1fr; gap: 3mm; padding: 1.5mm 0; }
.date, p { color: var(--d-muted); font-size: 0.9em; }
i { width: 2.5mm; height: 2.5mm; border: 0.5mm solid; border-radius: 50%; margin-top: 1.2mm; }
p { margin: 0.5mm 0 0; }
.planned strong { font-weight: 400; }`,
  },

  people: {
    template: `<div class="people" :style="{ gridTemplateColumns: 'repeat(' + component.columns + ', 1fr)' }">
  <div v-for="person in component.people" class="person">
    <span v-if="component.showInitials" class="initials" aria-hidden="true">{{ person.initials }}</span>
    <div>
      <strong>{{ person.name }}</strong>
      <div v-if="person.about">{{ person.about }}</div>
      <div v-if="person.contact">{{ person.contact }}</div>
    </div>
  </div>
</div>
<p v-if="!component.people.length">{{ t("noData") }}</p>`,
    css: `.people { display: grid; gap: 4mm 8mm; }
.person { display: flex; gap: 3mm; min-width: 0; overflow-wrap: anywhere; }
.person div { min-width: 0; color: var(--d-muted); font-size: 0.95em; }
strong { color: var(--d-heading); }
.initials { flex: none; width: 9mm; height: 9mm; border-radius: 50%; background: var(--d-primary); color: var(--d-bg); text-align: center; line-height: 9mm; font-size: 0.85em; }`,
  },

  "risk-matrix": {
    template: `<div class="matrix">
  <div>
    <small>{{ t("likelihood") }}</small>
    <table class="grid">
      <tr v-for="row in component.rows">
        <th>{{ row.likelihood }}</th>
        <td v-for="cell in row.cells" :style="{ background: cell.background }">{{ cell.risks.map(r => r.id).join(" ") }}</td>
      </tr>
      <tr>
        <th></th>
        <th v-for="cell in component.rows[0].cells">{{ cell.impact }}</th>
      </tr>
    </table>
    <small>{{ t("impact") }}</small>
  </div>
  <table v-if="component.showList && component.risks.length" class="list">
    <tr v-for="r in component.risks">
      <td><b :style="{ color: r.color }">{{ r.id }}</b></td>
      <td>{{ r.title }} <small v-if="r.owner">{{ r.owner }}</small></td>
      <td>{{ r.score }}</td>
    </tr>
  </table>
</div>`,
    css: `.matrix { display: flex; gap: 8mm; align-items: flex-start; }
small { color: var(--d-muted); }
.grid { border-collapse: separate; border-spacing: 0.6mm; }
.grid td { width: 11mm; height: 11mm; padding: 0; border: 0; text-align: center; vertical-align: middle; font-size: 0.8em; font-weight: 600; }
.grid th { padding: 1mm; border: 0; background: none; color: var(--d-muted); text-align: center; font-weight: 400; }
.list { flex: 1; border-collapse: collapse; }
.list td { border-bottom: 1px solid var(--d-border); padding: 1.5mm 3mm 1.5mm 0; vertical-align: top; }`,
  },

  "key-takeaways": {
    template: `<aside>
  <h4>{{ component.title }}</h4>
  <ol>
    <li v-for="point in component.points">{{ point }}</li>
  </ol>
</aside>`,
    css: `aside { background: var(--d-surface); border-left: 1mm solid var(--d-primary); padding: 4mm 6mm; }
h4 { margin: 0 0 2mm; }
ol { margin: 0; padding-left: 5mm; }
li { margin: 1mm 0; }`,
  },

  quote: {
    template: `<figure>
  <blockquote>{{ component.text }}</blockquote>
  <figcaption v-if="component.attribution">
    <strong>{{ component.attribution }}</strong>
    <span v-if="component.role">{{ component.role }}</span>
  </figcaption>
</figure>`,
    css: `figure { margin: 0; padding-left: 6mm; border-left: 0.6mm solid var(--d-primary); }
blockquote { margin: 0; padding: 0; border: 0; background: none; color: var(--d-heading); font-family: var(--d-font-heading); font-size: 1.3em; line-height: 1.4; }
figcaption { margin-top: 2mm; font-size: 0.9em; }
span { color: var(--d-muted); margin-left: 2mm; }`,
  },

  "doc-info": {
    template: `<dl>
  <div v-for="row in component.rows">
    <dt>{{ row.label }}</dt>
    <dd>{{ row.value }}</dd>
  </div>
</dl>`,
    css: `dl { margin: 0; }
dl div { display: grid; grid-template-columns: 35% 1fr; gap: 4mm; border-bottom: 1px solid var(--d-border); padding: 1.5mm 0; }
dt { color: var(--d-muted); }
dd { margin: 0; overflow-wrap: anywhere; }`,
  },

  "revision-history": {
    template: `<h4>{{ component.title }}</h4>
<table>
  <thead>
    <tr>
      <th v-for="c in component.columns" :style="{ width: c.width + '%' }">{{ c.label }}</th>
    </tr>
  </thead>
  <tbody>
    <tr v-for="v in component.versions">
      <td v-for="c in component.columns">{{ v[c.key] }}</td>
    </tr>
  </tbody>
</table>
<p v-if="!component.versions.length" class="empty">{{ t("noData") }}</p>`,
    css: css(`h4 { margin: 0 0 2mm; }`, TABLE, EMPTY),
  },

  field: { template: `<span>{{ component.text }}</span>`, css: "" },
  date: { template: `<span>{{ component.text }}</span>`, css: "" },
};
