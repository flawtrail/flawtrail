import { THEME_CODE_FORMAT, type ThemeCode } from "./theme-code";
import { SHORE } from "./theme-flawtrail-shore";
import { ASKED_VALUE, STANDARD_THEME_CODE } from "./theme-packages";

// Flawtrail: the report in the product's own look, drawn from its logo.
//
// The F is a trail, and its dot is a finding. On the cover every finding is a dot on
// that trail, larger the more serious it is, and the most serious one is the dot of the
// logo. The dots show how far each finding has come: red until somebody works on it,
// amber while they do, green with a tick when it is fixed. So a report that is printed
// again after the retest shows on its first page what has changed.
//
// Red, amber and green mean that and nothing else. How serious something is, is said in
// shades of purple and by size.
//
// Drawings carry their colours and a size as attributes, not in the stylesheet: a Word
// file gets them as pictures. The size is the one they have there.

/** A text of the theme's own in the report's language. */
const say = (en: string, nb: string) => `lang === 'nb' ? '${nb}' : '${en}'`;

const LEVELS = `['info', 'low', 'medium', 'high', 'critical']`;
/** How far a finding has come. "kept" is for what stays as it is: an accepted risk, or nothing wrong after all. */
const stateOf = (f: string) =>
  `(${f}.status === 'resolved' || (${f}.retest && ${f}.retest.passed) ? 'fixed' : ['in_progress', 'ready_for_retest'].includes(${f}.status) ? 'fixing' : ['risk_accepted', 'false_positive'].includes(${f}.status) ? 'kept' : 'found')`;
const colourOf = (state: string) => `{ found: s.found, fixing: s.fixing, fixed: s.fixed, kept: '#7d8299' }[${state}]`;

/** A tick in a circle of this radius around 0, 0. */
const TICK = "M-0.4 0.04L-0.1 0.34L0.44 -0.3";
/** A dot: the finding's number on it, or a tick once it is fixed. */
const dot = (o: { x: string; y: string; r: string; state: string; number: string; ring: number }) =>
  `<g :transform="'translate(' + ${o.x} + ' ' + ${o.y} + ')'">
  <circle :r="${o.r}" :fill="${colourOf(o.state)}" stroke="#ffffff" stroke-width="${o.ring}" />
  <path v-if="${o.state} === 'fixed'" :transform="'scale(' + ${o.r} + ')'" d="${TICK}" fill="none" stroke="#ffffff" stroke-width="0.2" stroke-linecap="round" stroke-linejoin="round" />
  <text v-else :y="${o.r} * 0.36" text-anchor="middle" :fill="${o.state} === 'fixing' ? '#1c1d38' : '#ffffff'" font-family="var(--d-font-heading)" :font-size="${o.r} * (${o.number} > 99 ? 0.72 : 1.02)" font-weight="800">{{ ${o.number} }}</text>
</g>`;

// The logo on the cover, in tenths of a millimetre: 50 of them to one of its 48 steps.
const F = { stem: 382, top: 382, bend: 600, foot: 2082, end: 1732, dotX: 1592, dotY: 1182, dotR: 260, stroke: 325 };
/** The way along the F, from the end of its upper arm to its foot. */
const WAY = { arm: F.end - F.stem - F.bend, bend: (F.bend * Math.PI) / 2, stem: F.foot - F.top - F.bend };
const LENGTH = Math.floor(WAY.arm + WAY.bend + WAY.stem);
/** Where that way is, every centimetre: templates have no sine. */
const PLACES = Array.from({ length: Math.floor(LENGTH / 10) + 1 }, (_, i) => {
  const at = i * 10;
  if (at <= WAY.arm) return [F.end - at, F.top];
  if (at >= WAY.arm + WAY.bend) return [F.stem, Math.round(F.top + F.bend + at - WAY.arm - WAY.bend)];
  const turn = (at - WAY.arm) / F.bend;
  return [Math.round(F.stem + F.bend - F.bend * Math.sin(turn)), Math.round(F.top + F.bend - F.bend * Math.cos(turn))];
});
/** How large a dot is, by how serious the finding is. */
const SIZE = `{ critical: 112, high: 98, medium: 84, low: 70, info: 58 }`;
/** More than these are never on the cover. */
const MOST = 60;

const trail = `<!-- The logo, with a dot for every finding. They stand further apart the fewer there are, and get smaller when there are many. -->
<template v-for="places in [${JSON.stringify(PLACES)}]">
  <template v-for="rest in [props.findings.slice(1, ${MOST}).map((f) => ({ number: f.number, state: ${stateOf("f")}, r: ${SIZE}[f.severity] }))]">
    <template v-for="scale in [max(0.6, min(1, ${LENGTH} / max(1, sum(rest, (d) => d.r * 2 + 26))))]">
      <template v-for="apart in [max(26 * scale, min(150, (${LENGTH} - sum(rest, (d) => d.r * 2 * scale)) / max(1, rest.length)))]">
        <template v-for="dots in [rest.map((d, i) => ({ number: d.number, state: d.state, r: d.r * scale, at: sum(rest.slice(0, i), (x) => x.r * 2 * scale + apart) + (d.r - rest[0].r) * scale })).filter((d) => d.at <= ${LENGTH})]">
          <svg class="fl-trail" viewBox="0 0 2100 2300" width="270" height="296" role="img" :aria-label="${say("The logo of Flawtrail, with the findings as dots on it", "Logoen til Flawtrail, med funnene som prikker på den")}">
            <path d="M${F.stem} ${F.foot}V${F.top + F.bend}A${F.bend} ${F.bend} 0 0 1 ${F.stem + F.bend} ${F.top}H${F.end}M${F.stem} ${F.foot - 300}a${F.bend} ${F.bend} 0 0 1 ${F.bend} -${F.bend}h50" fill="none" :stroke="s.coverTone === 'colour' ? '#ffffff' : 'var(--d-primary)'" stroke-width="${F.stroke}" stroke-linecap="round" stroke-linejoin="round" />
            <template v-for="d in dots">
              ${dot({ x: `places[round(d.at / 10)][0]`, y: `places[round(d.at / 10)][1]`, r: "d.r", state: "d.state", number: "d.number", ring: 13 })}
            </template>
            <circle v-if="!props.findings.length" cx="${F.dotX}" cy="${F.dotY}" r="${F.dotR}" :fill="props.clean ? s.fixed : s.found" />
            <path v-if="props.clean" transform="translate(${F.dotX} ${F.dotY}) scale(${F.dotR})" d="${TICK}" fill="none" stroke="#ffffff" stroke-width="0.17" stroke-linecap="round" stroke-linejoin="round" />
            <template v-for="f in props.findings.slice(0, 1)">
              ${dot({ x: String(F.dotX), y: String(F.dotY), r: String(F.dotR), state: stateOf("f"), number: "f.number", ring: 0 })}
            </template>
          </svg>
          <p v-if="props.findings.length" class="fl-trail-note"><theme-legend :findings="props.findings" /><template v-if="props.findings.length > dots.length + 1">{{ " " }}<theme-say :en="'There isn\u2019t room for all ' + props.findings.length + ' here.'" :nb="'Det er ikke plass til alle ' + props.findings.length + ' her.'" /></template></p>
        </template>
      </template>
    </template>
  </template>
</template>
`;

/** What the colours mean, those that are there. */
const legend = `<template v-if="props.findings.length === 1"><theme-say en="The dot is the finding." nb="Prikken viser funnet." /></template><template v-else><theme-say en="Every dot is a finding, and the large one is the most serious." nb="Hver prikk er et funn, og den store er det mest alvorlige." /></template><template v-for="there in [['found', 'fixing', 'fixed', 'kept'].filter((state) => props.findings.some((f) => ${stateOf("f")} === state))]">
  <template v-if="there.length === 1 && there[0] === 'found'">{{ " " }}<theme-say :en="(props.findings.length === 1 ? 'It turns' : 'They turn') + ' green when the fix has been tested.'" :nb="(props.findings.length === 1 ? 'Den' : 'De') + ' blir grønn' + (props.findings.length === 1 ? '' : 'e') + ' når rettingen er testet.'" /></template>
  <template v-else>{{ " " + there.map((state, i) => ({ found: ${say("red is open", "rødt er åpent")}, fixing: ${say("amber is being fixed", "gult rettes nå")}, fixed: ${say("green is fixed", "grønt er rettet")}, kept: ${say("grey stays as it is", "grått blir som det er")} })[state]).map((x, i) => i ? x : upper(x.slice(0, 1)) + x.slice(1)).join(", ") }}.</template>
</template>
`;

const cover = `<report-page kind="cover" class="fl-cover" :data-tone="s.coverTone">
  <theme-trail :findings="s.coverFindings ? findings : []" :clean="s.coverFindings && !findings.length" />
  <div class="fl-cover-title">
    <h1 :style="{ fontSize: round(s.titleSize * (doc.title.length > 70 ? 0.55 : doc.title.length > 34 ? 0.74 : 1), 1) + 'pt' }">{{ doc.title }}</h1>
    <p v-if="doc.subtitle">{{ doc.subtitle }}</p>
  </div>
  <div class="fl-cover-foot">
    <template v-for="logo in [s.coverTone === 'colour' ? tokens.identity.logoInverse : tokens.identity.logo]">
      <img v-if="logo" :src="logo" alt="" class="fl-logo" />
      <strong v-else>{{ tokens.identity.companyName }}</strong>
    </template>
    <dl>
      <div v-for="r in cover.rows">
        <dt>{{ r.label }}</dt>
        <dd>{{ r.value }}</dd>
      </div>
    </dl>
  </div>
</report-page>
`;

/** The four things a finding can be on its way, with room for their names above. */
const STOPS = [30, 243, 457, 670];
const railHead = `<svg class="fl-rail" viewBox="0 0 700 34" width="288" height="14" role="img" :aria-label="[t('open'), t('inProgress'), t('readyForRetest'), t('resolved')].join(', ')">
  <text v-for="(name, i) in [t('open'), t('inProgress'), t('readyForRetest'), t('resolved')]" :x="[5, ${STOPS[1]}, ${STOPS[2]}, 695][i]" y="25" :text-anchor="['start', 'middle', 'middle', 'end'][i]" fill="var(--d-muted)" font-family="var(--d-font-body)" font-size="26" font-weight="500">{{ name }}</text>
</svg>
`;
/** And the dot at the one where this finding is. What stays as it is isn't on its way. */
const rail = `<template v-for="state in [${stateOf("props.finding")}]">
  <template v-for="at in [state === 'fixed' ? 3 : max(0, ['in_progress', 'ready_for_retest'].indexOf(props.finding.status) + 1)]">
    <svg class="fl-rail" viewBox="0 0 700 60" width="288" height="25" role="img" :aria-label="props.finding.statusLabel || t('open')">
      <template v-if="state === 'kept'">
        <text x="76" y="40" fill="var(--d-heading)" font-family="var(--d-font-body)" font-size="29" font-weight="600">{{ props.finding.statusLabel }}</text>
      </template>
      <template v-else>
        <path d="M${STOPS[0]} 30H${STOPS[3]}" stroke="var(--d-border)" stroke-width="10" stroke-linecap="round" />
        <path v-if="at" :d="'M${STOPS[0]} 30H' + [${STOPS}][at]" stroke="var(--d-primary)" stroke-width="10" stroke-linecap="round" />
        <circle v-for="(x, i) in [${STOPS}]" :cx="x" cy="30" r="12" :fill="i < at ? 'var(--d-primary)' : 'var(--d-border)'" />
      </template>
      <circle :cx="[${STOPS}][at]" cy="30" r="27" :fill="${colourOf("state")}" stroke="#ffffff" stroke-width="5" />
      <path v-if="state === 'fixed'" :transform="'translate(' + [${STOPS}][at] + ' 30) scale(25)'" d="${TICK}" fill="none" stroke="#ffffff" stroke-width="0.24" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  </template>
</template>
`;

/** The number of a finding on a disc: darker and larger, the more serious. */
const disc = `<svg class="fl-disc" viewBox="0 0 100 100" width="34" height="34" role="img" :aria-label="props.finding.ref">
  <circle cx="50" cy="50" :r="{ critical: 48, high: 43, medium: 38, low: 33, info: 29 }[props.finding.severity]" :fill="'var(--d-sev-' + props.finding.severity + ')'" />
  <text x="50" y="65" text-anchor="middle" :fill="'var(--d-sev-' + props.finding.severity + '-on)'" font-family="var(--d-font-heading)" :font-size="props.finding.number > 99 ? 28 : 40" font-weight="800">{{ props.finding.number }}</text>
</svg>
`;

/** What there is of each on the page after the cover, in words: one of them, and several. */
const IN_WORDS = `{ fixed: [${say("resolved", "løst")}, ${say("resolved", "løst")}], fixing: [${say("being fixed", "under arbeid")}, ${say("being fixed", "under arbeid")}], found: [${say("open", "åpent")}, ${say("open", "åpne")}], kept: [${say("left as it is", "blir som det er")}, ${say("left as they are", "blir som de er")}] }`;
/** On that page. Each takes two or three lines of it. */
const ROWS = 10;
const standing = `<div class="sk-page-body fl-standing">
  <h1 class="fl-title"><theme-say en="How far each finding has come" nb="Hvor langt funnene har kommet" /></h1>
  <template v-for="there in [['fixed', 'fixing', 'found', 'kept'].map((state) => ({ state: state, n: count(findings, (f) => ${stateOf("f")} === state) })).filter((x) => x.n)]">
    <p class="fl-lead">{{ findings.length }} {{ findings.length === 1 && lang !== "nb" ? "finding" : lower(t("findings")) }}{{ there.length > 1 ? ": " + there.map((x) => x.n + " " + ${IN_WORDS}[x.state][x.n > 1 ? 1 : 0]).join(", ") : (findings.length > 1 ? (${say(", all ", ", alle ")}) : ", ") + ${IN_WORDS}[there[0].state][findings.length > 1 ? 1 : 0] }}.</p>
  </template>
  <table class="fl-list">
    <colgroup><col style="width: 8%" /><col style="width: 42%" /><col style="width: 50%" /></colgroup>
    <thead>
      <tr><th></th><th></th><th><theme-rail-head /></th></tr>
    </thead>
    <tbody>
      <tr v-for="f in findings.slice(0, ${ROWS})">
        <td><theme-disc :finding="f" /></td>
        <td><a :href="f.href" class="fl-list-title"><strong>{{ f.title }}</strong></a><p>{{ f.severityLabel + (f.cvss ? " " + f.cvss.scoreText : "") }}</p></td>
        <td><theme-rail :finding="f" /></td>
      </tr>
    </tbody>
  </table>
  <p v-if="findings.length > ${ROWS}" class="fl-more"><theme-say :en="'These are the first ${ROWS} of ' + findings.length + ', the most serious ones. All of them are in the report.'" :nb="'Dette er de ${ROWS} første av ' + findings.length + ', de mest alvorlige. Alle står i rapporten.'" /></p>
  <dl class="fl-about">
    <div v-if="report.engagement.startDate"><dt>{{ t("testPeriod") }}</dt><dd>{{ formatDate(report.engagement.startDate) }}<template v-if="report.engagement.endDate"> – {{ formatDate(report.engagement.endDate) }}</template></dd></div>
    <div v-if="report.systems.length"><dt>{{ t("system") }}</dt><dd>{{ report.systems.slice(0, 4).map((x) => x.name).join(", ") }}<template v-if="report.systems.length > 4">, +{{ report.systems.length - 4 }}</template></dd></div>
    <div v-if="report.team.length"><dt>{{ t("team") }}</dt><dd>{{ report.team.slice(0, 5).map((x) => x.name).join(", ") }}</dd></div>
  </dl>
</div>
`;

const contents = `<div class="sk-toc-title" role="heading" aria-level="1">{{ t("contents") }}</div>
<ol class="sk-toc-list">
  <li v-for="e in toc" class="sk-toc-entry" :data-level="e.level">
    <a :href="e.href">
      <template v-for="state in [(e.level === 2 && findings.length < 150 ? findings.filter((f) => e.title.startsWith(f.ref + ' ')).slice(0, 1).map((f) => ${stateOf("f")}) : [])[0] || 'none']"><span class="fl-stop" :data-state="state"></span></template>
      <span class="sk-toc-num">{{ e.number }}</span>
      <span class="sk-toc-text">{{ e.title }}</span>
      <span class="sk-toc-leader" aria-hidden="true"></span>
      <span class="sk-toc-page" :data-for="e.id"></span>
    </a>
  </li>
</ol>
`;

/** Rings, and as many of them filled as the finding is serious. */
const rings = `<template v-for="deep in [${LEVELS}.indexOf(props.finding.severity)]">
  <svg class="fl-rings" viewBox="0 0 300 300" width="113" height="113" role="img" :aria-label="props.finding.severityLabel">
    <circle v-for="n in 5" cx="150" cy="150" :r="172 - n * 27" fill="none" stroke="var(--d-border)" stroke-width="3" />
    <circle cx="150" cy="150" :r="37 + 27 * deep" :fill="'var(--d-sev-' + props.finding.severity + ')'" />
    <text v-if="props.finding.cvss" x="150" y="169" text-anchor="middle" :fill="'var(--d-sev-' + props.finding.severity + '-on)'" font-family="var(--d-font-heading)" :font-size="deep ? 58 : 40" font-weight="800">{{ props.finding.cvss.scoreText }}</text>
  </svg>
</template>
`;

const part = (name: string, field: string) => `  <div v-if="finding.${field}" class="fl-part">
    <h4>{{ t("${name}") }}</h4>
    <report-rich :content="finding.${field}" />
  </div>
`;

const finding = `<template v-for="state in [${stateOf("finding")}]">
<div class="fl-finding" :data-sev="finding.severity">
  <div class="fl-head" data-atom>
    <theme-rings :finding="finding" />
    <div>
      <p class="fl-level"><strong>{{ finding.severityLabel }}</strong></p>
      <dl class="fl-facts">
        <div v-if="finding.ratingNote"><dt>{{ t("rating") }}</dt><dd>{{ finding.ratingNote }}</dd></div>
        <div v-if="finding.affected.length"><dt>{{ t("affected") }}</dt><dd class="fl-mono">{{ finding.affected.slice(0, 6).join(", ") }}<template v-if="finding.affected.length > 6">, +{{ finding.affected.length - 6 }}</template></dd></div>
        <div v-for="x in finding.asked"><dt>{{ x.label }}</dt><dd>${ASKED_VALUE}</dd></div>
        <div v-if="finding.system"><dt>{{ t("system") }}</dt><dd>{{ finding.system }}</dd></div>
        <div v-if="finding.cwe"><dt>{{ t("cwe") }}</dt><dd>{{ finding.cwe }}</dd></div>
        <div v-if="finding.owasp"><dt>{{ t("owasp") }}</dt><dd>{{ finding.owasp }}</dd></div>
        <div v-if="finding.cvss"><dt>{{ t("cvss") }} {{ finding.cvss.version }}</dt><dd class="fl-mono">{{ finding.cvss.vector }}</dd></div>
      </dl>
    </div>
  </div>
${part("description", "description")}${part("impact", "impact")}${part("stepsToReproduce", "steps")}  <div v-if="finding.evidence.length" class="fl-part">
    <h4>{{ t("evidence") }}</h4>
    <theme-evidence />
  </div>
  <div v-if="finding.affected.length > 6" class="fl-part">
    <h4>{{ t("affected") }}</h4>
    <ul class="fl-mono"><li v-for="a in finding.affected">{{ a }}</li></ul>
  </div>
${part("recommendation", "recommendation")}  <div v-if="finding.references.length" class="fl-part">
    <h4>{{ t("references") }}</h4>
    <ul class="sk-c-refs">
      <li v-for="r in finding.references"><a v-if="r.url" :href="r.url">{{ r.text }}</a><template v-else>{{ r.text }}</template></li>
    </ul>
  </div>
  <!-- Where the trail has come to. -->
  <div class="fl-part fl-end" :data-state="state">
    <h4>{{ finding.retest ? t(finding.retest.passed ? "fixed" : "notFixed") : finding.statusLabel || t("open") }}</h4>
    <p v-if="finding.retest">{{ t("retested") }}{{ finding.retest.dateText ? " " + finding.retest.dateText : "" }}{{ finding.retest.tester ? " " + t("by") + " " + finding.retest.tester : "" }}.</p>
    <report-rich v-if="finding.retest" :content="finding.retest.note" />
    <p v-else-if="report.sla[finding.severity] && ['found', 'fixing'].includes(state)">{{ t("timeToFix") }}: {{ report.sla[finding.severity] }} {{ t("days") }}.</p>
  </div>
</div>
</template>
`;

export const FLAWTRAIL_THEME_CODE: ThemeCode = {
  format: THEME_CODE_FORMAT,
  templates: {
    document: `<theme-cover />

<report-page v-if="s.standing && findings.length">
  <theme-standing />
</report-page>

<report-flow v-if="s.contents && toc.length" kind="toc">
  <theme-contents />
</report-flow>

<report-flow>
  <report-body />
</report-flow>

<report-page v-if="s.back" kind="cover" class="fl-back">
  <theme-back />
</report-page>
`,
    cover,
    trail,
    legend,
    say: `{{ lang === "nb" ? props.nb : props.en }}\n`,
    standing,
    "rail-head": railHead,
    rail,
    disc,
    contents,
    finding,
    rings,
    evidence: STANDARD_THEME_CODE.templates.evidence!,
    header: `<div class="sk-chrome sk-page-header fl-header">
  <strong>{{ doc.title }}</strong>
  <span></span>
  <span>{{ doc.reference }}</span>
</div>
`,
    footer: `<div class="sk-chrome sk-page-footer fl-footer">
  <span>{{ tokens.identity.companyName }}</span>
  <span>{{ doc.label }}</span>
  <span class="fl-page">{{ page.number }} / {{ page.total }}</span>
</div>
`,
    back: `<theme-shore />
<div class="fl-back-text">
  <h1>{{ s.backTitle || (${say("Questions about this report?", "Spørsmål om rapporten?")}) }}</h1>
  <p>{{ s.backText || (${say("Ask the people who did the test. They can explain any finding, help plan a fix, or test again when it is done.", "Spør dem som gjorde testen. De kan forklare funnene, hjelpe til med å planlegge rettingen, eller teste på nytt når den er gjort.")}) }}</p>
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
`,
    shore: SHORE,
  },
  styles: `/* Cover: the logo as large as the page is wide, and the title in the corner it leaves free. */
.fl-cover { color: var(--d-heading); background: var(--d-surface); font-family: var(--d-font-body); }
.fl-cover[data-tone="colour"] { color: {{ onColor(tokens.colors.primary) }}; background: var(--d-primary); }
.fl-trail { position: absolute; inset: 0 0 auto; display: block; width: 210mm; height: 230mm; }
.fl-cover-title { position: absolute; right: 20mm; bottom: 73mm; left: 68mm; }
.fl-cover-title h1 { margin: 0; font-family: var(--d-font-heading); font-weight: 800; line-height: 1.02; letter-spacing: -0.04em; word-spacing: 0.06em; text-wrap: balance; overflow-wrap: break-word; }
.fl-cover-title p { margin: 4mm 0 0; font-size: 13.5pt; font-weight: 500; line-height: 1.35; text-wrap: balance; }
.fl-trail-note { position: absolute; right: 20mm; bottom: 53mm; left: 68mm; min-height: 9mm; margin: 0; font-size: 9pt; line-height: 1.45; text-wrap: balance; }
.fl-cover-foot { position: absolute; right: 20mm; bottom: 16mm; left: 22mm; }
.fl-cover-foot > strong { display: block; font-family: var(--d-font-heading); font-size: 13pt; font-weight: 800; letter-spacing: -0.02em; }
.fl-logo { display: block; height: var(--d-logo-h); max-width: 70mm; object-fit: contain; object-position: left center; }
.fl-cover-foot dl { display: grid; grid-auto-flow: column; grid-auto-columns: auto; justify-content: space-between; gap: 6mm; margin: 5mm 0 0; font-size: 9pt; line-height: 1.4; }
.fl-cover-foot dt { opacity: 0.78; }
.fl-cover-foot dd { margin: 0; font-weight: 650; }

/* Where each finding is */
.fl-standing { font-family: var(--d-font-body); color: var(--d-text); }
.fl-title, .sk-toc-title { margin: 0 0 4mm; font-family: var(--d-font-heading); font-size: 30pt; font-weight: 800; line-height: 1.05; letter-spacing: -0.035em; word-spacing: 0.06em; color: var(--d-heading); }
.fl-lead { margin: 0 0 8mm; font-size: 13pt; line-height: 1.4; color: var(--d-heading); }
.fl-list { width: 100%; border-collapse: collapse; font-size: 9.5pt; line-height: 1.35; }
.fl-list td, .fl-list th { padding: 2.3mm 4mm 2.3mm 0; border-bottom: 0.5pt solid var(--d-border); text-align: left; vertical-align: middle; }
.fl-list th { padding-top: 0; padding-bottom: 1.2mm; }
.fl-list :is(td, th):last-child { padding-right: 0; }
.fl-list-title { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; color: var(--d-heading); text-decoration: none; text-wrap: pretty; }
.fl-list strong { font-weight: 650; }
.fl-list p { margin: 0.4mm 0 0; font-size: 9pt; }
.fl-disc { display: block; width: 9mm; height: 9mm; }
.fl-rail { display: block; width: 100%; height: auto; }
.fl-more { margin: 3mm 0 0; font-size: 9pt; color: var(--d-muted); }
.fl-about { position: absolute; right: 0; bottom: 0; left: 0; display: flex; justify-content: space-between; gap: 8mm; margin: 0; font-size: 9pt; line-height: 1.4; }
.fl-about dt { color: var(--d-muted); }
.fl-about dd { margin: 0; font-weight: 650; color: var(--d-heading); }

/* The trail in the margin: of the contents, and of every finding. */
.sk-page, .sk-prose, .fl-finding { --fl-line: 1.1mm; --fl-hang: 11mm; }
.sk-toc-title { margin-bottom: 7mm; }
.sk-toc-entry a { position: relative; }
.sk-toc-entry[data-level] a { padding-left: var(--fl-hang); }
.sk-toc-entry[data-level] { margin: 0; }
.sk-toc-entry[data-level="1"] { padding: 3mm 0 1.2mm; font-family: var(--d-font-heading); font-size: 13pt; font-weight: 750; letter-spacing: -0.015em; color: var(--d-heading); }
.sk-toc-entry[data-level="2"] { padding: 0 0 1.4mm; font-size: 10pt; }
.sk-toc-entry { position: relative; word-spacing: 0.06em; }
.sk-toc-entry::before { content: ""; position: absolute; top: 0; bottom: 0; left: calc(2mm - var(--fl-line) / 2); width: var(--fl-line); background: var(--d-border); }
.sk-toc-entry:first-child::before { top: 5.5mm; }
.sk-toc-entry:last-child::before { bottom: 50%; }
.fl-stop { position: absolute; top: 0.62em; left: 2mm; width: 4mm; height: 4mm; border-radius: 50%; transform: translate(-50%, -50%); box-sizing: border-box; border: 0.9mm solid var(--d-primary); background: var(--d-bg); }
.sk-toc-entry[data-level="2"] .fl-stop { width: 2.6mm; height: 2.6mm; border-width: 0; background: var(--d-border); }
{{#each ["found", "fixing", "fixed"] as state}}
.sk-toc-entry .fl-stop[data-state="{{ state }}"] { width: 3.2mm; height: 3.2mm; background: {{ s[state] }}; }
.fl-end[data-state="{{ state }}"] > h4::before { background: {{ s[state] }}; }
{{/each}}
.sk-toc-entry .fl-stop[data-state="kept"] { width: 3.2mm; height: 3.2mm; background: #7d8299; }

/* Body */
.sk-prose > h1 { --fl-number: 15mm; line-height: 1.05; }
.sk-prose > h2 { --fl-number: 12mm; line-height: 1.2; }
.sk-prose > :is(h1, h2) { word-spacing: 0.06em; }
.sk-prose > :is(h1, h2):has(.sk-hnum) { padding-left: var(--fl-number); text-indent: calc(-1 * var(--fl-number)); }
.sk-prose > :is(h1, h2) > .sk-hnum { display: inline-block; min-width: var(--fl-number); margin: 0; text-indent: 0; color: var(--d-primary); }
.sk-prose > .sk-cmp { margin-bottom: 5mm; }
.sk-prose > p + .sk-cmp { margin-top: 5mm; }
.sk-prose .sk-callout:not([data-tone="success"], [data-tone="warning"], [data-tone="danger"]) { background: var(--d-surface); }

/* A finding */
.fl-head { display: grid; grid-template-columns: 30mm minmax(0, 1fr); column-gap: 6mm; align-items: start; margin: 4.5mm 0 6mm; font-family: var(--d-font-body); }
.fl-rings { display: block; width: 30mm; height: 30mm; }
.fl-head .fl-level { margin: 0 0 1.5mm; font-family: var(--d-font-heading); font-size: 17pt; line-height: 1.1; letter-spacing: -0.025em; color: var(--d-heading); }
.fl-level strong { font-weight: 800; }
.fl-facts { margin: 0; font-size: 9pt; line-height: 1.4; }
.fl-facts > div { display: grid; grid-template-columns: 24mm minmax(0, 1fr); column-gap: 3mm; padding: 0.5mm 0; }
.fl-facts dt { color: var(--d-muted); }
.fl-facts dd { margin: 0; color: var(--d-heading); overflow-wrap: anywhere; }
.fl-mono { font-family: var(--d-font-mono); font-size: 7.5pt; line-height: 1.65; }

.fl-part { position: relative; padding: 0 0 5.5mm var(--fl-hang); }
.fl-part > :last-child { margin-bottom: 0; }
.fl-part::before { content: ""; position: absolute; top: 0; bottom: 0; left: calc(2mm - var(--fl-line) / 2); width: var(--fl-line); background: var(--d-border); }
.fl-head + .fl-part::before { top: 2mm; }
.fl-part > h4 { position: relative; margin: 0 0 1.5mm; font-family: var(--d-font-heading); font-size: 11.5pt; font-weight: 750; line-height: 1.35; letter-spacing: -0.012em; color: var(--d-heading); }
.fl-part > h4::before { content: ""; position: absolute; top: 0.68em; left: calc(2mm - var(--fl-hang)); width: 4mm; height: 4mm; box-sizing: border-box; border: 0.9mm solid var(--d-primary); border-radius: 50%; background: var(--d-bg); transform: translate(-50%, -50%); }
.fl-end { padding-bottom: 2mm; }
.fl-end::before { bottom: auto; height: 2mm; }
.fl-end > h4::before { width: 5.4mm; height: 5.4mm; border: 0.7mm solid var(--d-bg); background: #7d8299; }
.fl-end > h4 { margin-bottom: 0.5mm; }

/* An attack path is a trail too. */
.sk-c-path-steps > li::before { left: calc(3.5mm - var(--fl-line) / 2); width: var(--fl-line); background: var(--d-border); }
.sk-c-path .sk-c-path-n { border-width: 0.9mm; border-color: var(--d-primary); }
.sk-c-path .sk-c-path-end .sk-c-path-n { background: var(--d-primary); }

.fl-header, .fl-footer { font-family: var(--d-font-body); }
.fl-header strong { font-weight: 650; }
.fl-header > :last-child, .fl-footer > :last-child { text-align: right; }
.fl-footer > :nth-child(2) { text-align: center; }
.fl-page { font-weight: 700; color: var(--d-heading); font-variant-numeric: tabular-nums; }

/* The last page */
.fl-back { color: #1c1d38; background: #f1f0ff; font-family: var(--d-font-body); }
.fl-shore { position: absolute; inset: 0; display: block; width: 100%; height: 100%; }
.fl-back-text { position: absolute; top: 28mm; right: 30mm; left: 22mm; font-size: 11pt; line-height: 1.55; }
.fl-back-text h1 { margin: 0 0 5mm; font-family: var(--d-font-heading); font-size: 30pt; font-weight: 800; line-height: 1.05; letter-spacing: -0.035em; word-spacing: 0.06em; text-wrap: balance; }
.fl-back-text p { max-width: 120mm; margin: 0 0 9mm; white-space: pre-line; }
.fl-back-text table { width: 100%; margin: 0 0 9mm; border-collapse: collapse; font-size: 10pt; line-height: 1.35; }
.fl-back-text th, .fl-back-text td { padding: 2.2mm 4mm 2.2mm 0; border-bottom: 0.5pt solid rgb(28 29 56 / 0.28); text-align: left; vertical-align: baseline; }
.fl-back-text th { font-weight: 700; }
.fl-back-text a { color: inherit; }
`,
  settings: {
    groups: [
      {
        section: "Brand",
        title: "Identity",
        icon: "stamp",
        description: "Shown on the cover and in the footer.",
        fields: [{ token: "identity.companyName" }, { token: "identity.logo" }, { token: "identity.logoInverse" }, { token: "identity.logoHeight" }],
      },
      {
        section: "Brand",
        title: "Colours",
        fields: [{ token: "colors.primary", label: "The trail" }, { token: "colors.surface", label: "Paper of the cover, and boxes" }, { token: "colors.heading" }, { token: "colors.link" }],
      },
      {
        section: "Brand",
        title: "How far a finding has come",
        description: "The colour of its dot. How serious it is has other colours, under Severity.",
        fields: [
          { key: "found", label: "Open", type: "color", default: "#db4439" },
          { key: "fixing", label: "Being fixed", type: "color", default: "#f0a830" },
          { key: "fixed", label: "Fixed", type: "color", default: "#0e9a6b" },
        ],
      },
      {
        title: "Cover",
        icon: "map",
        fields: [
          { key: "coverTone", label: "Background", type: "select", default: "paper", options: [{ label: "Paper", value: "paper" }, { label: "Primary colour", value: "colour" }] },
          { key: "titleSize", label: "Title size", type: "number", default: 40, min: 22, max: 54, unit: "pt", help: "Long titles are set smaller by themselves." },
          { key: "coverFindings", label: "Findings on the trail", type: "boolean", default: true, help: "Turn it off when the cover may be seen by people who shouldn't know the result. The logo is there without them." },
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
          { key: "standing", label: "Where each finding is", type: "boolean", default: true, help: "One page after the cover: every finding, and how far it has come." },
          { key: "contents", label: "Table of contents", type: "boolean", default: true },
          { token: "page.h1NewPage" },
        ],
      },
      {
        title: "Last page",
        icon: "mail",
        description: "Who to ask, over a fjord.",
        fields: [
          { key: "back", label: "Add a last page", type: "boolean", default: true },
          { key: "backTitle", label: "Heading", type: "text", help: "Empty: “Questions about this report?”, in the report's language." },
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
