import { THEME_CODE_FORMAT, type ThemeCode } from "./theme-code";
import { AREAS, CHART, DEPTH_LINES, ENDS, LAND_LINES, PER_DEPTH, SLOTS } from "./theme-fathom-chart";
import { ASKED_VALUE, STANDARD_THEME_CODE } from "./theme-packages";

// Fathom: a report drawn like a sea chart, to show how far theme code goes.
//
// How serious something is, is how deep it lies. The five severity colours are
// the water at five depths, on the cover (seen from above), on the page after it
// (seen from the side) and in the gauge of each finding. An attack path is a
// course through the findings it uses, on to the depth of the path as a whole.
//
// Drawings carry their colours and a size as attributes, not in the stylesheet:
// a Word file gets them as pictures.

const LEVELS = `['info', 'low', 'medium', 'high', 'critical']`;
/** A text of the theme's own in the report's language. */
const say = (en: string, nb: string) => `lang === 'nb' ? '${nb}' : '${en}'`;

/** What is written on the water: where, and turned how far. TAKEN in scripts/fathom-chart.ts keeps it free. */
const WRITTEN = `[{ level: 'info', x: 975, y: 715, turn: -7 }, { level: 'low', x: 1500, y: 2130, turn: 0 }, { level: 'medium', x: 1010, y: 2105, turn: -2 }, { level: 'high', x: 1640, y: 1632, turn: -31 }, { level: 'critical', x: 1090, y: 1782, turn: -26 }]`;

const chart = `<!-- The sea from above. Every number is a finding: its CVSS score, written as charts write a depth. -->
<template v-for="found in [${LEVELS}.map((level) => props.findings.filter((f) => f.severity === level).slice(0, ${PER_DEPTH}).map((f, i) => ({ ref: f.ref, level: level, score: f.cvss ? f.cvss.score : null, x: ${SLOTS}[level][i][0], y: ${SLOTS}[level][i][1] })))]">
  <template v-for="marks in [found[0].concat(found[1], found[2], found[3], found[4])]">
    <svg class="fa-chart" viewBox="0 0 ${CHART.width} ${CHART.height}" width="300" height="345" preserveAspectRatio="xMidYMin slice" role="img" :aria-label="${say("A sea chart with the findings as depths", "Et sjøkart med funnene som dybder")}">
      <rect width="${CHART.width}" height="${CHART.height}" :fill="s.land" />
      <path d="${LAND_LINES}" fill="none" stroke="var(--d-primary)" stroke-opacity="0.11" stroke-width="2" />
${(["info", "low", "medium", "high", "critical"] as const).map((level) => `      <path d="${AREAS[level]}" fill="var(--d-sev-${level})" fill-rule="evenodd" stroke="var(--d-primary)" stroke-opacity="0.45" stroke-width="2.5" />`).join("\n")}
      <theme-depth-lines />
      <path v-for="n in 4" :d="'M' + n * ${CHART.width / 5} + ' 0V${CHART.height}M0 ' + n * ${CHART.height / 5} + 'H${CHART.width}'" fill="none" stroke="var(--d-primary)" stroke-opacity="0.14" stroke-width="2" />
      <text v-for="w in ${WRITTEN}" :transform="'translate(' + w.x + ' ' + w.y + ') rotate(' + w.turn + ')'" :fill="'var(--d-sev-' + w.level + '-on)'" fill-opacity="0.82" font-family="var(--d-font-heading)" font-style="italic" font-size="50" letter-spacing="5">{{ t(w.level) }}</text>
      <template v-for="(p, i) in (props.paths || []).slice(0, 3)">
        <template v-for="course in [[{ x: [640, 330, 1525][i], y: [872, 806, 632][i] }].concat(p.steps.map((step) => marks.find((m) => m.ref === step.ref)).filter((m) => m), [{ x: ${ENDS}[p.severity][i][0], y: ${ENDS}[p.severity][i][1] }])]">
          <polyline :points="course.map((c) => c.x + ',' + c.y).join(' ')" fill="none" stroke="#ffffff" stroke-opacity="0.9" stroke-width="15" stroke-linejoin="round" />
          <polyline :points="course.map((c) => c.x + ',' + c.y).join(' ')" fill="none" stroke="var(--d-accent)" stroke-width="7" stroke-linejoin="round" stroke-dasharray="36 16" />
          <circle :cx="course[0].x" :cy="course[0].y" r="17" fill="var(--d-accent)" stroke="#ffffff" stroke-width="6" />
          <circle v-for="c in course.slice(1, -1)" :cx="c.x" :cy="c.y" r="34" fill="#ffffff" stroke="var(--d-accent)" stroke-width="7" />
          <circle :cx="course[course.length - 1].x" :cy="course[course.length - 1].y" r="44" fill="var(--d-accent)" stroke="#ffffff" stroke-width="7" />
          <circle :cx="course[course.length - 1].x" :cy="course[course.length - 1].y" r="15" fill="#ffffff" />
        </template>
      </template>
      <template v-for="m in marks">
        <circle :cx="m.x" :cy="m.y" r="13" fill="#ffffff" stroke="var(--d-primary)" stroke-width="7" />
        <text v-if="m.score !== null" :x="m.x + 40" :y="m.y + 40" :fill="'var(--d-sev-' + m.level + '-on)'" font-family="var(--d-font-body)" font-size="62" font-weight="600">{{ floor(m.score) }}<tspan dy="17" font-size="42">{{ round((m.score - floor(m.score)) * 10) }}</tspan></text>
      </template>
    </svg>
  </template>
</template>
`;

const cover = `<report-page kind="cover" class="fa-cover">
  <div class="fa-map">
    <theme-chart :findings="s.coverFindings ? findings : []" :paths="s.coverFindings ? report.attackPaths : []" />
    <div class="fa-map-head">
      <img v-if="cover.logo" :src="cover.logo" alt="" class="fa-logo" />
      <strong v-else>{{ tokens.identity.companyName }}</strong>
      <h1 :style="{ fontSize: round(s.titleSize * (doc.title.length > 70 ? 0.55 : doc.title.length > 36 ? 0.75 : 1), 1) + 'pt' }">{{ doc.title }}</h1>
      <p v-if="doc.subtitle">{{ doc.subtitle }}</p>
    </div>
  </div>
  <p v-if="s.coverFindings && findings.length" class="fa-map-note"><theme-say en="Each number is a finding's CVSS score. The deeper it lies, the more serious it is." nb="Hvert tall er CVSS-poengsummen til et funn. Jo dypere det ligger, desto alvorligere er det." /> <theme-say v-if="report.attackPaths.length" en="The dashed line is an attack path." nb="Den stiplede linjen er en angrepsvei." /> <theme-say v-if="${LEVELS}.some((level) => count(findings, (f) => f.severity === level) > ${PER_DEPTH})" :en="'There are more findings than fit on the chart: ' + findings.length + ' in all.'" :nb="'Det er flere funn enn det er plass til på kartet: ' + findings.length + ' i alt.'" /></p>
  <dl class="fa-cover-rows">
    <div v-for="r in cover.rows">
      <dt>{{ r.label }}</dt>
      <dd>{{ r.value }}</dd>
    </div>
  </dl>
</report-page>
`;

// 170 by 100 mm. The surface is at 60, and each depth is 180 deep.
const profile = `<!-- The same water from the side: a line dropped to every finding, and the sea floor that follows from them.
     With more than forty findings the floor alone says how many lie how deep. -->
<template v-for="shown in [findings.slice(0, 1000)]">
  <template v-for="wide in [1110 / shown.length]">
    <template v-for="marks in [shown.map((f, i) => ({ ref: f.ref, x: 290 + wide * (i + 0.5), y: 60 + 180 * (${LEVELS}.indexOf(f.severity) + min(0.8, max(0.3, f.cvss ? (f.cvss.score - [0, 0, 4, 7, 9][${LEVELS}.indexOf(f.severity)]) / [1, 4, 3, 2, 1][${LEVELS}.indexOf(f.severity)] : 0.5))) }))]">
      <svg class="fa-profile" viewBox="0 0 1700 980" width="642" height="370" role="img" :aria-label="${say("The findings by how serious they are", "Funnene etter hvor alvorlige de er")}">
        <template v-for="(level, i) in ${LEVELS}">
          <rect x="290" :y="60 + 180 * i" width="1110" height="180" :fill="'var(--d-sev-' + level + ')'" />
          <text x="0" :y="60 + 180 * i + 102" fill="var(--d-heading)" font-family="var(--d-font-heading)" font-style="italic" font-size="42">{{ t(level) }}</text>
          <text v-if="report.sla[level]" x="1430" :y="60 + 180 * i + 100" fill="var(--d-text)" font-family="var(--d-font-body)" font-size="34">{{ report.sla[level] }} {{ t("days") }}</text>
        </template>
        <path :d="'M290 ' + marks[0].y + 'H' + marks[0].x + marks.slice(1).map((m, i) => 'C' + (marks[i].x + wide / 2) + ' ' + marks[i].y + ' ' + (marks[i].x + wide / 2) + ' ' + m.y + ' ' + m.x + ' ' + m.y).join('') + 'H1400V960H290Z'" :fill="s.land" stroke="var(--d-primary)" stroke-width="3" />
        <path d="M290 240H1400M290 420H1400M290 600H1400M290 780H1400" stroke="var(--d-primary)" stroke-opacity="0.2" stroke-width="2" stroke-dasharray="4 10" />
        <path d="M290 60H1400" stroke="var(--d-primary)" stroke-width="5" />
        <template v-for="m in shown.length > 40 ? [] : marks">
          <path :d="'M' + m.x + ' 60V' + m.y" stroke="#ffffff" stroke-width="7" stroke-opacity="0.75" />
          <path :d="'M' + m.x + ' 60V' + m.y" stroke="var(--d-primary)" stroke-width="2.5" />
        </template>
        <template v-for="p in report.attackPaths.slice(0, 3)">
          <template v-for="course in [p.steps.map((step) => marks.find((m) => m.ref === step.ref)).filter((m) => m)]">
            <template v-if="course.length">
              <template v-for="end in [{ x: course[course.length - 1].x, y: 60 + 180 * (${LEVELS}.indexOf(p.severity) + 0.86) }]">
                <polyline :points="course.concat([end]).map((c) => c.x + ',' + c.y).join(' ')" fill="none" stroke="#ffffff" stroke-opacity="0.9" stroke-width="13" stroke-linejoin="round" />
                <polyline :points="course.concat([end]).map((c) => c.x + ',' + c.y).join(' ')" fill="none" stroke="var(--d-accent)" stroke-width="6" stroke-linejoin="round" stroke-dasharray="26 12" />
                <circle v-for="c in course" :cx="c.x" :cy="c.y" r="13" fill="#ffffff" stroke="var(--d-primary)" stroke-width="6" />
                <circle :cx="end.x" :cy="end.y" r="24" fill="var(--d-accent)" stroke="#ffffff" stroke-width="6" />
                <circle :cx="end.x" :cy="end.y" r="8" fill="#ffffff" />
              </template>
            </template>
          </template>
        </template>
        <template v-for="m in shown.length > 40 ? [] : marks">
          <circle :cx="m.x" :cy="m.y" r="13" fill="#ffffff" stroke="var(--d-primary)" stroke-width="6" />
          <text v-if="wide >= 74" :x="m.x" y="38" text-anchor="middle" fill="var(--d-heading)" font-family="var(--d-font-body)" font-size="32" font-weight="600">{{ m.ref }}</text>
        </template>
        <text x="1430" y="38" fill="var(--d-muted)" font-family="var(--d-font-body)" font-size="32">{{ t("timeToFix") }}</text>
      </svg>
    </template>
  </template>
</template>
`;

const glance = `<div class="sk-page-body fa-glance">
  <h1 class="fa-title"><theme-say en="At a glance" nb="Kort fortalt" /></h1>
  <p class="fa-lead">{{ findings.length }} {{ findings.length === 1 && lang !== "nb" ? "finding" : lower(t("findings")) }}<template v-for="grave in [count(findings, (f) => f.severity === 'high' || f.severity === 'critical')]"><template v-if="grave && findings.length > 1">, <theme-say :en="grave + ' of them high or critical'" :nb="'hvorav ' + grave + (grave === 1 ? ' høyt eller kritisk' : ' høye eller kritiske')" /></template></template>.</p>
  <template v-for="ends in [report.attackPaths.map((p) => p.outcome).filter((o) => o).slice(0, 2)]">
    <p v-if="ends.length" class="fa-reach"><theme-say en="Combined, they reach:" nb="Til sammen fører de til:" /> <template v-for="(end, i) in ends">{{ i ? (lang === "nb" ? " og " : " and ") : "" }}<strong>{{ end }}</strong></template></p>
  </template>
  <theme-profile />
  <h2 class="fa-sub"><theme-say v-if="findings.length === 1" en="What to fix" nb="Dette må rettes" /><theme-say v-else en="Fix these first" nb="Rett disse først" /></h2>
  <table class="fa-first">
    <colgroup><col style="width: 9%" /><col style="width: 61%" /><col style="width: 19%" /><col style="width: 11%" /></colgroup>
    <tbody>
      <tr v-for="f in findings.slice(0, report.attackPaths.length > 1 ? 4 : 5)">
        <th>{{ f.ref }}</th>
        <td class="fa-first-title">{{ f.title }}</td>
        <td><span class="sk-sev" :data-sev="f.severity">{{ f.severityLabel }}</span></td>
        <td class="fa-first-page"><template v-for="e in toc.filter((e) => e.title.startsWith(f.ref + ' ')).slice(0, 1)">{{ lower(t("page")) }} <span :data-for="e.id"></span></template></td>
      </tr>
    </tbody>
  </table>
  <dl class="fa-voyage">
    <div v-if="report.engagement.startDate"><dt>{{ t("testPeriod") }}</dt><dd>{{ formatDate(report.engagement.startDate) }} <template v-if="report.engagement.endDate">– {{ formatDate(report.engagement.endDate) }}</template></dd></div>
    <div v-if="report.systems.length"><dt>{{ t("system") }}</dt><dd>{{ report.systems.slice(0, 4).map((x) => x.name).join(", ") }}<template v-if="report.systems.length > 4">, +{{ report.systems.length - 4 }}</template></dd></div>
    <div v-if="report.team.length"><dt>{{ t("team") }}</dt><dd>{{ report.team.slice(0, 5).map((x) => x.name).join(", ") }}</dd></div>
  </dl>
</div>
`;

const contents = `<div class="sk-toc-title" role="heading" aria-level="1">{{ t("contents") }}</div>
<ol class="sk-toc-list">
  <li v-for="e in toc" class="sk-toc-entry" :data-level="e.level">
    <a :href="e.href">
      <span class="sk-toc-num">{{ e.number }}</span>
      <span class="sk-toc-text">{{ e.title }}</span>
      <template v-for="f in e.level === 2 && findings.length < 150 ? findings.filter((f) => e.title.startsWith(f.ref + ' ')).slice(0, 1) : []">{{ " " }}<span class="sk-sev" :data-sev="f.severity">{{ f.severityLabel }}</span></template>
      <span class="sk-toc-leader" aria-hidden="true"></span>
      <span class="sk-toc-page" :data-for="e.id"></span>
    </a>
  </li>
</ol>
`;

// 38 by 49 mm, beside a finding. Water down to where the finding lies, and its score there.
const gauge = `<template v-for="deep in [${LEVELS}.indexOf(props.severity)]">
  <svg class="fa-gauge" viewBox="0 0 380 490" width="144" height="185" role="img" :aria-label="props.label + (props.score ? ', ' + props.score : '')">
    <rect v-for="(level, i) in ${LEVELS}" x="0" :y="20 + 90 * i" width="86" height="90" :fill="i <= deep ? 'var(--d-sev-' + level + ')' : 'none'" stroke="var(--d-primary)" stroke-opacity="0.35" stroke-width="2" />
    <path :d="'M43 20V' + (65 + 90 * deep)" stroke="#ffffff" stroke-width="8" stroke-opacity="0.7" />
    <path :d="'M43 20V' + (65 + 90 * deep)" stroke="var(--d-primary)" stroke-width="3" />
    <path d="M0 20H86" stroke="var(--d-primary)" stroke-width="6" />
    <circle cx="43" :cy="65 + 90 * deep" r="17" fill="#ffffff" stroke="var(--d-primary)" stroke-width="7" />
    <text v-if="props.score" x="118" :y="75 + 90 * deep" fill="var(--d-heading)" font-family="var(--d-font-heading)" font-size="128" font-weight="500" letter-spacing="-4">{{ props.score }}</text>
    <text x="122" :y="(props.score ? 119 : 78) + 90 * deep" fill="var(--d-heading)" font-family="var(--d-font-heading)" font-style="italic" font-size="39">{{ props.label }}</text>
  </svg>
</template>
`;

/** A CVSS metric: what it is called, its values, and how many of the marks each one fills. */
const metric = (keys: string, en: string, nb: string, of: number, values: Record<string, [en: string, nb: string, marks: number]>) =>
  `{ keys: [${keys.split(" ").map((k) => `'${k}:'`).join(", ")}], name: ${say(en, nb)}, of: ${of}, values: { ${Object.entries(values).map(([k, [e, n, m]]) => `${k}: { name: ${say(e, n)}, marks: ${m} }`).join(", ")} } }`;
const harm = (keys: string, en: string, nb: string) => metric(keys, en, nb, 2, { H: ["High", "Høy", 2], L: ["Low", "Lav", 1], N: ["None", "Ingen", 0] });

const vector = `<!-- A CVSS vector in words. More marks: easier to do, or worse when done. -->
<template v-for="parts in [props.vector.split('/')]">
  <div class="fa-vector">
    <dl v-for="group in [
      { name: ${say("What it takes", "Hva som skal til")}, metrics: [
        ${metric("AV", "Attack vector", "Angrepsvektor", 4, { N: ["Network", "Nettverk", 4], A: ["Adjacent", "Nærliggende", 3], L: ["Local", "Lokal", 2], P: ["Physical", "Fysisk", 1] })},
        ${metric("AC", "Complexity", "Kompleksitet", 2, { L: ["Low", "Lav", 2], H: ["High", "Høy", 1] })},
        ${metric("AT", "Requirements", "Forutsetninger", 2, { N: ["None", "Ingen", 2], P: ["Present", "Finnes", 1] })},
        ${metric("PR", "Privileges", "Rettigheter", 3, { N: ["None", "Ingen", 3], L: ["Low", "Lave", 2], H: ["High", "Høye", 1] })},
        ${metric("UI", "User interaction", "Medvirkning", 2, { N: ["None", "Ingen", 2], P: ["Passive", "Passiv", 1], A: ["Active", "Aktiv", 1], R: ["Required", "Kreves", 1] })}] },
      { name: ${say("What it harms", "Hva det skader")}, metrics: [
        ${harm("C VC SC", "Confidentiality", "Konfidensialitet")},
        ${harm("I VI SI", "Integrity", "Integritet")},
        ${harm("A VA SA", "Availability", "Tilgjengelighet")}] }]">
      <div class="fa-vector-name"><dt>{{ group.name }}</dt></div>
      <template v-for="m in group.metrics">
        <div v-for="v in parts.filter((p) => m.keys.some((k) => p.startsWith(k))).map((p) => m.values[p.split(':')[1]]).filter((v) => v).sort((a, b) => b.marks - a.marks).slice(0, 1)">
          <dt>{{ m.name }}</dt>
          <dd>{{ v.name }}</dd>
          <dd class="fa-marks" aria-hidden="true"><i v-for="n in m.of" :data-on="string(n <= v.marks)"></i></dd>
        </div>
      </template>
    </dl>
  </div>
</template>
`;

const finding = `<div class="fa-finding" :data-sev="finding.severity">
  <div class="fa-finding-head" data-atom>
    <theme-gauge :severity="finding.severity" :label="finding.severityLabel" :score="finding.cvss ? finding.cvss.scoreText : ''" />
    <div class="fa-finding-facts">
      <theme-vector v-if="finding.cvss && s.explainScore" :vector="finding.cvss.vector" />
      <dl class="fa-facts">
        <div v-if="finding.ratingNote"><dt>{{ t("rating") }}</dt><dd>{{ finding.ratingNote }}</dd></div>
        <div v-if="finding.affected.length"><dt>{{ t("affected") }}</dt><dd class="fa-mono">{{ finding.affected.slice(0, 6).join(", ") }}<template v-if="finding.affected.length > 6">, +{{ finding.affected.length - 6 }}</template></dd></div>
        <div v-for="x in finding.asked"><dt>{{ x.label }}</dt><dd>${ASKED_VALUE}</dd></div>
        <div v-if="finding.system"><dt>{{ t("system") }}</dt><dd>{{ finding.system }}</dd></div>
        <div v-if="finding.cwe"><dt>{{ t("cwe") }}</dt><dd>{{ finding.cwe }}</dd></div>
        <div v-if="finding.owasp"><dt>{{ t("owasp") }}</dt><dd>{{ finding.owasp }}</dd></div>
        <div v-if="finding.status"><dt>{{ t("status") }}</dt><dd>{{ finding.statusLabel }}</dd></div>
        <div v-if="finding.cvss"><dt>{{ t("cvss") }} {{ finding.cvss.version }}</dt><dd class="fa-mono">{{ finding.cvss.vector }}</dd></div>
      </dl>
    </div>
  </div>
  <div v-for="part in [{ name: 'description', text: finding.description }, { name: 'impact', text: finding.impact }, { name: 'stepsToReproduce', text: finding.steps }].filter((x) => x.text)" class="fa-part">
    <h4>{{ t(part.name) }}</h4>
    <report-rich :content="part.text" />
  </div>
  <div v-if="finding.evidence.length" class="fa-part">
    <h4>{{ t("evidence") }}</h4>
    <theme-evidence />
  </div>
  <div v-if="finding.affected.length > 6" class="fa-part">
    <h4>{{ t("affected") }}</h4>
    <ul class="fa-mono"><li v-for="a in finding.affected">{{ a }}</li></ul>
  </div>
  <div v-if="finding.recommendation" class="fa-part fa-ground">
    <h4>{{ t("recommendation") }}</h4>
    <report-rich :content="finding.recommendation" />
  </div>
  <div v-if="finding.references.length" class="fa-part">
    <h4>{{ t("references") }}</h4>
    <ul class="sk-c-refs">
      <li v-for="r in finding.references"><a v-if="r.url" :href="r.url">{{ r.text }}</a><template v-else>{{ r.text }}</template></li>
    </ul>
  </div>
  <div v-if="finding.retest" class="fa-part">
    <h4>{{ t("retest") }}</h4>
    <p class="sk-c-retest" :data-result="finding.retest.result"><strong>{{ t(finding.retest.passed ? "fixed" : "notFixed") }}.</strong> {{ t("retested") }}{{ finding.retest.dateText ? " " + finding.retest.dateText : "" }}{{ finding.retest.tester ? " " + t("by") + " " + finding.retest.tester : "" }}.</p>
    <report-rich :content="finding.retest.note" />
  </div>
</div>
`;

export const FATHOM_THEME_CODE: ThemeCode = {
  format: THEME_CODE_FORMAT,
  templates: {
    document: `<theme-cover />

<report-page v-if="s.glance && findings.length">
  <theme-glance />
</report-page>

<report-flow v-if="s.contents && toc.length" kind="toc">
  <theme-contents />
</report-flow>

<report-flow>
  <report-body />
</report-flow>

<report-page v-if="s.back" kind="cover" class="fa-back">
  <theme-back />
</report-page>
`,
    cover,
    chart,
    "depth-lines": `<path d="${DEPTH_LINES}" fill="none" stroke="#ffffff" stroke-opacity="0.42" stroke-width="2" />\n`,
    say: `{{ lang === "nb" ? props.nb : props.en }}\n`,
    glance,
    profile,
    contents,
    finding,
    gauge,
    vector,
    evidence: STANDARD_THEME_CODE.templates.evidence!,
    background: `<!-- A scale along the edge, one step per page. The line goes as deep as this page. -->
<div v-if="s.ruler && page.kind !== 'cover' && page.total" class="fa-ruler" :style="{ '--fa-step': 100 / page.total + '%', '--fa-here': (100 * (page.number - 0.5)) / page.total + '%' }"></div>
`,
    header: `<div class="sk-chrome sk-page-header fa-header">
  <span>{{ doc.title }}</span>
  <span></span>
  <span>{{ doc.reference }}</span>
</div>
`,
    footer: `<div class="sk-chrome sk-page-footer fa-footer">
  <span>{{ tokens.identity.companyName }}</span>
  <span>{{ doc.label }}</span>
  <span class="fa-page">{{ page.number }} / {{ page.total }}</span>
</div>
`,
    back: `<div class="fa-back-sea">
  <svg viewBox="700 900 1240 1330" width="620" height="665" preserveAspectRatio="xMidYMid slice" role="presentation" aria-label=" "><theme-depth-lines /></svg>
</div>
<div class="fa-back-text">
  <h1>{{ s.backTitle || (${say("Questions about this report", "Spørsmål om rapporten")}) }}</h1>
  <p>{{ s.backText || (${say("The people below did the test. They can explain any finding, help plan a fix, or test again when it is done.", "De som står her, gjorde testen. De kan forklare funnene, hjelpe til med å planlegge utbedringen, eller teste på nytt når den er gjort.")}) }}</p>
  <table v-if="report.team.length">
    <tbody>
      <tr v-for="p in report.team.slice(0, 8)">
        <th>{{ p.name }}</th>
        <td>{{ p.role }}</td>
        <td>{{ p.organisation }}</td>
      </tr>
    </tbody>
  </table>
  <p v-if="s.backEmail"><a :href="'mailto:' + s.backEmail">{{ s.backEmail }}</a></p>
</div>
<strong class="fa-back-company">{{ tokens.identity.companyName }}</strong>
`,
  },
  styles: `/* Text stands in a column to the right. What names it hangs in the margin to
   the left: section numbers, the parts of a finding, the depth gauge. */
.fa-cover, .fa-back, .fa-glance, .sk-prose { --fa-margin: 42mm; }

/* Cover: a chart with its frame, and what charts print below it. */
.fa-cover { display: flex; flex-direction: column; padding: 8mm 8mm 9mm; color: var(--d-heading); background: var(--d-bg); }
.fa-map { position: relative; flex: 1; min-height: 0; border: 0.75pt solid var(--d-primary); padding: 2.6mm; }
/* The scale around the chart: ten steps along each side, every other one filled. */
.fa-map::before {
  content: "";
  position: absolute;
  inset: 0.7mm;
  background:
    linear-gradient(to right, var(--d-primary) 50%, transparent 50%) top left / 20% 1.2mm repeat-x,
    linear-gradient(to left, var(--d-primary) 50%, transparent 50%) bottom left / 20% 1.2mm repeat-x,
    linear-gradient(to bottom, var(--d-primary) 50%, transparent 50%) top left / 1.2mm 20% repeat-y,
    linear-gradient(to top, var(--d-primary) 50%, transparent 50%) top right / 1.2mm 20% repeat-y;
}
.fa-chart { position: relative; display: block; width: 100%; height: 100%; outline: 0.75pt solid var(--d-primary); }
.fa-map-head { position: absolute; inset: 14mm 14mm auto; }
.fa-map-head strong { font-family: var(--d-font-body); font-size: 11pt; font-weight: 650; }
.fa-logo { display: block; height: var(--d-logo-h); max-width: 70mm; object-fit: contain; object-position: left center; }
.fa-map-head h1 { max-width: 128mm; margin: 11mm 0 0; font-family: var(--d-font-heading); font-weight: 500; line-height: 1.02; letter-spacing: -0.022em; text-wrap: balance; }
.fa-map-head p { max-width: 90mm; margin: 4mm 0 0; font-family: var(--d-font-heading); font-size: 15pt; font-style: italic; line-height: 1.3; text-wrap: balance; }
.fa-map-note { margin: 3mm 0 0; font-family: var(--d-font-heading); font-size: 9pt; font-style: italic; line-height: 1.4; color: var(--d-text); text-wrap: balance; }
.fa-cover-rows { display: grid; grid-template-columns: repeat(auto-fit, minmax(27mm, 1fr)); gap: 3mm 6mm; margin: 6mm 0 0; font-family: var(--d-font-body); font-size: 9.5pt; line-height: 1.35; }
.fa-cover-rows dt { color: var(--d-muted); }
.fa-cover-rows dd { margin: 0; font-weight: 600; }

/* At a glance */
.fa-glance { font-family: var(--d-font-body); color: var(--d-text); }
.fa-title, .sk-toc-title { margin: 0 0 6mm; font-family: var(--d-font-heading); font-size: var(--d-h1-size); font-weight: var(--d-h1-weight); line-height: 1.1; letter-spacing: -0.015em; color: var(--d-heading); }
.fa-lead { margin: 0; font-family: var(--d-font-heading); font-size: 17pt; line-height: 1.3; color: var(--d-heading); text-wrap: balance; }
.fa-reach { margin: 2.5mm 0 0; font-size: 11pt; line-height: 1.45; }
.fa-reach strong { font-weight: 650; color: var(--d-heading); }
.fa-profile { display: block; width: 100%; height: auto; margin: 9mm 0 0; }
.fa-sub { margin: 9mm 0 2.5mm; font-family: var(--d-font-heading); font-size: 14pt; font-weight: 550; line-height: 1.2; color: var(--d-heading); }
.fa-first { width: 100%; border-collapse: collapse; font-size: 10pt; line-height: 1.35; }
.fa-first th, .fa-first td { padding: 1.7mm 4mm 1.7mm 0; border-bottom: 0.5pt solid var(--d-border); text-align: left; vertical-align: baseline; white-space: nowrap; }
.fa-first th { font-weight: 600; color: var(--d-muted); }
.fa-first .fa-first-title { font-weight: 600; color: var(--d-heading); white-space: normal; }
.fa-first .fa-first-page { padding-right: 0; text-align: right; color: var(--d-muted); font-variant-numeric: tabular-nums; }
.fa-voyage { position: absolute; right: 0; bottom: 0; left: 0; display: grid; grid-template-columns: repeat(3, auto); justify-content: space-between; gap: 8mm; margin: 0; font-size: 9pt; line-height: 1.4; }
.fa-voyage dt { color: var(--d-muted); }
.fa-voyage dd { margin: 0; font-weight: 600; color: var(--d-heading); }

/* Contents */
.sk-toc-title { margin-left: var(--fa-margin); }
.sk-toc-entry a { position: relative; padding-left: var(--fa-margin); }
.sk-toc-entry[data-level] a { padding-left: var(--fa-margin); }
.sk-toc-entry .sk-toc-num { position: absolute; left: 0; font-weight: 400; color: var(--d-muted); }
.sk-toc-entry[data-level="1"] { margin-top: 6mm; font-family: var(--d-font-heading); font-size: 14pt; font-weight: 500; }
.sk-toc-entry[data-level="2"] { margin-top: 2mm; font-family: var(--d-font-body); font-size: 10pt; font-weight: 400; line-height: 1.35; }
.sk-toc-entry .sk-sev { flex: none; margin-left: 3mm; }

/* Body: the column of text. Tables and drawings take the whole width. */
.sk-prose > :is(h1, h2, h3, h4, p, ul, ol:not(.sk-toc-list), pre, blockquote, hr, .sk-callout), .sk-prose > .sk-cmp > :is(p, .sk-c-path, .sk-callout) { margin-left: var(--fa-margin); }
.sk-prose > ul, .sk-prose > ol:not(.sk-toc-list), .fa-part > ul, .fa-part > ol { padding-left: 1.2em; }
.sk-prose > h1, .sk-prose > h2, .sk-prose > h3 { position: relative; }
.sk-prose > h1 { padding-top: 7mm; }
/* Every main section starts below a length of the chart's scale. */
.sk-prose > h1::before { content: ""; position: absolute; top: 0; left: calc(-1 * var(--fa-margin)); width: var(--d-content-w); height: 1.3mm; border: 0.5pt solid var(--d-primary); background: repeating-linear-gradient(to right, var(--d-primary) 0 10%, transparent 10% 20%); }
.sk-prose > :is(h1, h2, h3) > .sk-hnum { position: absolute; left: calc(-1 * var(--fa-margin)); margin: 0; font-weight: 400; color: var(--d-muted); }
.sk-prose > h2 { line-height: 1.22; }

/* The serif is for headings and names. In tables and drawings it is the sans. */
.sk-cmp > :not(.fa-finding), .fa-finding .sk-c-evidence, .sk-sev, .sk-prose table { --d-font-heading: var(--d-font-body); }
.sk-prose > .sk-cmp { margin-bottom: 5mm; }

/* A finding */
.fa-finding-head { display: grid; grid-template-columns: calc(var(--fa-margin) - 4mm) minmax(0, 1fr); column-gap: 4mm; margin: 2mm 0 3mm; font-family: var(--d-font-body); }
.fa-gauge { display: block; width: 38mm; height: 49mm; }
.fa-vector { display: grid; grid-template-columns: 1fr 1fr; column-gap: 8mm; margin-bottom: 5mm; }
.fa-vector dl { margin: 0; font-size: 9pt; line-height: 1.3; }
.fa-vector dl > div { display: grid; grid-template-columns: minmax(0, 1fr) auto 12.5mm; align-items: center; column-gap: 2mm; padding: 1mm 0; border-bottom: 0.5pt solid var(--d-border); }
.fa-vector dt { color: var(--d-text); }
.fa-vector dd { margin: 0; font-weight: 600; color: var(--d-heading); }
.fa-vector .fa-vector-name { display: block; padding: 0 0 1mm; border-color: var(--d-primary); }
.fa-vector .fa-vector-name dt { font-family: var(--d-font-heading); font-size: 11pt; font-style: italic; color: var(--d-heading); }
.fa-marks { display: flex; justify-content: flex-end; gap: 0.6mm; }
.fa-marks i { width: 2.6mm; height: 2.6mm; border: 0.5pt solid var(--d-primary); border-radius: 50%; }
.fa-marks i[data-on="true"] { background: var(--d-primary); }
.fa-facts { margin: 0; font-size: 9pt; line-height: 1.4; }
.fa-facts > div { display: grid; grid-template-columns: 26mm minmax(0, 1fr); column-gap: 3mm; padding: 0.6mm 0; }
.fa-facts dt { color: var(--d-muted); }
.fa-facts dd { margin: 0; color: var(--d-heading); overflow-wrap: anywhere; }
.fa-mono { font-family: var(--d-font-mono); font-size: 7.5pt; line-height: 1.65; }

.fa-part { position: relative; padding-top: 4.5mm; }
.fa-part[data-split="tail"], .fa-part[data-split="mid"] { padding-top: 0; }
.fa-part > * { margin-left: var(--fa-margin); }
.fa-part > :last-child { margin-bottom: 0; }
/* What a part is called hangs beside it, on the line its text starts on. */
.fa-part > h4 { position: absolute; left: 0; width: 38mm; margin: 0; font-family: var(--d-font-heading); font-size: 12pt; font-style: italic; font-weight: 500; line-height: 1.3; color: var(--d-heading); }
/* What to do about it stands on firm ground. */
.fa-ground { margin-top: 5mm; padding: 4mm 5mm 4mm 0; background: linear-gradient(to right, transparent var(--fa-margin), color-mix(in srgb, {{ s.land }} 62%, var(--d-bg)) var(--fa-margin)); }
.fa-ground[data-split] { padding: 4mm 5mm 4mm 0; }
.fa-ground > *:not(h4) { margin-left: calc(var(--fa-margin) + 5mm); }

/* An attack path is drawn as a course. */
.sk-c-path-steps > li::before { width: 0; background: none; border-left: 1.6pt dashed var(--d-accent); }
.sk-c-path .sk-c-path-n { border: 1.4pt solid var(--d-accent); background: var(--d-bg); color: var(--d-heading); }
.sk-c-path .sk-c-path-end .sk-c-path-n { background: var(--d-accent); box-shadow: inset 0 0 0 1.9mm var(--d-accent), inset 0 0 0 4mm var(--d-bg); }

/* The scale along the edge of the pages, with a weight that sinks page by page */
.fa-ruler { position: absolute; top: 24mm; right: 8mm; bottom: 24mm; width: 1.2mm; border-top: 1pt solid var(--d-primary); background: repeating-linear-gradient(to bottom, color-mix(in srgb, var(--d-primary) 22%, transparent) 0 var(--fa-step), color-mix(in srgb, var(--d-primary) 7%, transparent) var(--fa-step) calc(2 * var(--fa-step))); }
.fa-ruler::before { content: ""; position: absolute; top: 0; left: calc(50% - 0.4pt); width: 0.8pt; height: var(--fa-here); background: var(--d-primary); }
.fa-ruler::after { content: ""; position: absolute; top: calc(var(--fa-here) - 1.4mm); left: calc(50% - 1.4mm); box-sizing: border-box; width: 2.8mm; height: 2.8mm; border: 1.6pt solid var(--d-primary); border-radius: 50%; background: var(--d-bg); }
.fa-header, .fa-footer { font-family: var(--d-font-body); }
.fa-header > :last-child, .fa-footer > :last-child { text-align: right; }
.fa-footer > :nth-child(2) { text-align: center; }
.fa-page { font-weight: 650; color: var(--d-heading); font-variant-numeric: tabular-nums; }

/* The back */
.fa-back { color: {{ onColor(tokens.severity.critical) }}; background: var(--d-sev-critical); font-family: var(--d-font-body); }
.fa-back-sea { position: absolute; inset: 0; opacity: 0.32; }
.fa-back-sea svg { display: block; width: 100%; height: 100%; }
.fa-back-text { position: absolute; top: 34mm; left: 22mm; width: 124mm; font-size: 11pt; line-height: 1.5; }
.fa-back-text h1 { margin: 0 0 6mm; font-family: var(--d-font-heading); font-size: 26pt; font-weight: 500; line-height: 1.12; letter-spacing: -0.015em; text-wrap: balance; }
.fa-back-text p { margin: 0 0 10mm; white-space: pre-line; }
.fa-back-text table { width: 100%; margin: 0 0 10mm; border-collapse: collapse; font-size: 10pt; line-height: 1.35; }
.fa-back-text th, .fa-back-text td { padding: 2mm 4mm 2mm 0; border-bottom: 0.5pt solid color-mix(in srgb, currentColor 40%, transparent); text-align: left; vertical-align: baseline; }
.fa-back-text th { font-weight: 650; }
.fa-back-text a { color: inherit; }
.fa-back-company { position: absolute; bottom: 20mm; left: 22mm; font-size: 11pt; font-weight: 650; }
`,
  settings: {
    groups: [
      {
        section: "Brand",
        title: "Identity",
        icon: "stamp",
        description: "Shown on the chart, in the footer and on the back.",
        fields: [{ token: "identity.companyName" }, { token: "identity.logo" }, { token: "identity.logoHeight" }],
      },
      {
        section: "Brand",
        title: "Colours",
        description: "The water has the five severity colours. Change them under Severity, and the whole chart follows.",
        fields: [
          { token: "colors.primary", label: "Lines and frames" },
          { token: "colors.accent", label: "Attack paths" },
          { key: "land", label: "Land", type: "color", default: "#f3e4b4" },
          { token: "colors.heading" },
          { token: "colors.link" },
        ],
      },
      {
        title: "Cover",
        icon: "map",
        fields: [
          { key: "titleSize", label: "Title size", type: "number", default: 46, min: 24, max: 64, unit: "pt", help: "Long titles are set smaller by themselves." },
          { key: "coverFindings", label: "Findings and attack paths on the chart", type: "boolean", default: true, help: "Turn it off when the cover may be seen by people who shouldn't know the result." },
          { token: "cover.showDate" },
          { token: "cover.showVersion" },
          { token: "cover.showCustomer" },
          { token: "cover.showAuthor" },
          { token: "cover.showReference" },
          { token: "cover.showLabel" },
        ],
      },
      {
        title: "Pages",
        icon: "panel-top",
        fields: [
          { key: "glance", label: "At a glance", type: "boolean", default: true, help: "One page after the cover: every finding by depth, and what to fix first." },
          { key: "contents", label: "Table of contents", type: "boolean", default: true },
          { key: "explainScore", label: "Say what a CVSS score is made of", type: "boolean", default: true, help: "Beside each finding, in words." },
          { key: "ruler", label: "Scale along the edge", type: "boolean", default: true, help: "Shows how far into the report a page is." },
          { token: "page.h1NewPage" },
        ],
      },
      {
        title: "Back",
        icon: "mail",
        description: "The last page of the report.",
        fields: [
          { key: "back", label: "Add a back page", type: "boolean", default: true },
          { key: "backTitle", label: "Heading", type: "text", help: "Empty: “Questions about this report”, in the report's language." },
          { key: "backText", label: "Text", type: "textarea", help: "Empty: that the people below can explain a finding or test again." },
          { key: "backEmail", label: "Email address", type: "text" },
        ],
      },
      { builtin: "severity" },
      { builtin: "type" },
      { builtin: "page" },
      { builtin: "tables" },
      { builtin: "watermark" },
      { builtin: "labels" },
    ],
  },
};
