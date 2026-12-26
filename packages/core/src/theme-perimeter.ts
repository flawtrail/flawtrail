import { THEME_CODE_FORMAT, type ThemeCode } from "./theme-code";
import { ASKED_VALUE, STANDARD_THEME_CODE } from "./theme-packages";

// Perimeter: the report of a firm that tests others, drawn as a floor plan.
//
// Rooms are named by who belongs in them. A finding is a door in one of the
// walls, left open to those outside it. Which wall follows from the rights the
// finding takes, which its CVSS vector says. The way in goes through the doors.
//
// Drawings carry their colours and a size as attributes, not in the stylesheet:
// a Word file gets them as pictures.

/** A text of the theme's own in the report's language. */
const say = (en: string, nb: string) => `lang === 'nb' ? '${nb}' : '${en}'`;

/** Who belongs outside the first wall, and behind each of the three. */
const ROOMS = `[${say("Anybody", "Alle")}, ${say("Users", "Brukere")}, ${say("Administrators", "Administratorer")}, ${say("Nobody", "Ingen")}]`;
/** The wall a finding opens: 0 to anybody, 1 to those with an account, 2 to those with special rights. -1 without a CVSS vector. */
const wallOf = (f: string) => `(${f}.cvss ? ['/PR:N', '/PR:L', '/PR:H'].findIndex((r) => ${f}.cvss.vector.includes(r)) : -1)`;
const fixed = (f: string) => `(${f}.status === 'resolved' || (${f}.retest && ${f}.retest.result === 'passed'))`;

// The plan of the cover, 210 by 150 mm in tenths. The walls stand further to the
// right the deeper in, so that the way in comes from the left and there is room
// for the names. A door is where it is in its wall, and how far that wall is turned.
const WALLS = [
  { x: 420, y: 140, w: 1530, h: 1230 },
  { x: 930, y: 310, w: 880, h: 930 },
  { x: 1440, y: 480, w: 230, h: 610 },
];
type Door = { x: number; y: number; turn: number };
/** On the left: kept for the way in. */
const WAY_DOORS: Door[][] = [[980, 840, 700], [740, 880, 1020], [880, 740, 1010]].map((ys, i) => ys.map((y) => ({ x: WALLS[i]!.x, y, turn: 270 })));
/** For all others. The doors of neighbouring walls stand between each other's. */
const DOORS: Door[][] = [
  { along: [940, 1510, 560, 1320, 1860, 750, 1700, 1130], down: [660, 1020, 300, 840, 1200, 480] },
  { along: [1225, 1605, 1035, 1415], down: [750, 1110, 570, 930] },
  { along: [1525], down: [1015] },
].map(({ along, down }, i) => {
  const { x, y, w, h } = WALLS[i]!;
  // Top, right, bottom, and so on: a few doors are spread, not lined up.
  return Array.from({ length: 8 }, (_, n) => [
    along[n] && { x: along[n], y, turn: 0 },
    down[n] && { x: x + w, y: down[n], turn: 90 },
    along.at(-1 - n) && { x: along.at(-1 - n)!, y: y + h, turn: 180 },
  ]).flat().filter((d) => !!d);
});
const js = (v: unknown) => JSON.stringify(v).replaceAll('"', "");

/** The number of a finding on its door. */
const disc = (f: string, x: string, y: string, r = 36) =>
  `<circle :cx="${x}" :cy="${y}" r="${r}" :fill="'var(--d-sev-' + ${f}.severity + ')'" stroke="#ffffff" stroke-width="7" />
<text :x="${x}" :y="${y} + ${Math.round(r * 0.37)}" text-anchor="middle" :fill="'var(--d-sev-' + ${f}.severity + '-on)'" font-family="var(--d-font-heading)" :font-size="${f}.number > 99 ? ${Math.round(r * 0.78)} : ${Math.round(r * 1.06)}" font-weight="800">{{ ${f}.number }}</text>`;

/** An open door in a wall that runs from left to right, with the outside above it. */
const LEAF = `<path d="M-42 0H42" stroke="#ffffff" stroke-width="32" />
<path d="M42 0A84 84 0 0 1 -42 84" fill="none" stroke="var(--d-primary)" stroke-width="3" />
<path d="M-42 -15V84" stroke="var(--d-primary)" stroke-width="9" />`;

const plan = `<!-- The plan. Doors on the way in stand on the left, where the way comes from. -->
<template v-for="steps in [(props.path ? props.path.steps : []).map((x) => x.ref)]">
  <template v-for="placed in [[0, 1, 2].map((w) => props.findings.filter((f) => ${wallOf("f")} === w))]">
    <template v-for="ways in [placed.map((list, w) => list.filter((f) => steps.includes(f.ref)).slice(0, 3).map((f, i) => ({ ref: f.ref, wall: w, number: f.number, severity: f.severity, x: ${js(WAY_DOORS)}[w][i].x, y: ${js(WAY_DOORS)}[w][i].y, turn: 270 })))]"><template v-for="way in [ways[0].concat(ways[1], ways[2])]">
      <template v-for="others in [placed.map((list, w) => list.filter((f) => !way.some((d) => d.ref === f.ref)).slice(0, ${js(DOORS.map((d) => d.length))}[w]).map((f, i) => ({ ref: f.ref, wall: w, number: f.number, severity: f.severity, x: ${js(DOORS)}[w][i].x, y: ${js(DOORS)}[w][i].y, turn: ${js(DOORS)}[w][i].turn })))]"><template v-for="rest in [others[0].concat(others[1], others[2])]">
        <svg class="pe-plan" viewBox="0 0 2100 1500" width="400" height="286" role="img" :aria-label="${say("A floor plan with the findings as open doors", "En plantegning med funnene som åpne dører")}">
          <rect width="2100" height="1500" fill="var(--d-accent)" />
${WALLS.map(({ x, y, w, h }, i) => `          <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#ffffff" fill-opacity="${[0.55, 0.6, 1][i]}" stroke="none" />\n          <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="var(--d-primary)" stroke-width="30" />`).join("\n")}
          <template v-for="rooms in [${ROOMS}]">
${[[140, 305, 53], [WALLS[0]!.x + 45, 305, 53], [WALLS[1]!.x + 45, 475, 53], [WALLS[2]!.x + 34, 632, 45]].map(([x, y, size], i) => `            <text x="${x}" y="${y}" fill="var(--d-primary)" font-family="var(--d-font-heading)" font-size="${size}" font-weight="800" letter-spacing="-1">{{ rooms[${i}] }}</text>`).join("\n")}
          </template>
          <!-- Somebody who got further than the next wall in one go walks through that wall. -->
          <template v-for="(d, i) in way">
            <path v-for="w in [0, 1, 2].filter((w) => w < d.wall && w > (i ? way[i - 1].wall : -1))" :d="'M' + ${js(WALLS.map((w) => w.x))}[w] + ' ' + (d.y - 30) + 'v60'" stroke="#ffffff" stroke-width="32" />
          </template>
          <g v-for="d in way.concat(rest)" :transform="'translate(' + d.x + ' ' + d.y + ') rotate(' + d.turn + ')'">
            ${LEAF.replaceAll("\n", "\n            ")}
          </g>
          <template v-if="way.length">
            <template v-for="last in [way[way.length - 1]]">
              <template v-for="end in [{ x: [690, 1200, 1545][last.wall], y: last.y }]">
                <template v-for="d in ['M-20 ' + way[0].y + way.map((d, i) => i && way[i - 1].wall !== d.wall ? 'H' + (d.x - 250) + 'V' + d.y + 'H' + (d.x - 72) : i ? 'V' + d.y : 'H' + (d.x - 72)).join('') + 'H' + end.x]">
                  <path :d="d" fill="none" stroke="#ffffff" stroke-width="27" stroke-linejoin="round" />
                  <path :d="d" fill="none" stroke="var(--d-secondary)" stroke-width="15" stroke-linejoin="round" />
                </template>
                <circle :cx="end.x" :cy="end.y" r="44" fill="var(--d-secondary)" stroke="#ffffff" stroke-width="8" />
                <path :d="'M' + (end.x - 15) + ' ' + (end.y - 15) + 'l30 30m0 -30l-30 30'" stroke="#ffffff" stroke-width="10" stroke-linecap="round" />
              </template>
            </template>
          </template>
          <template v-for="d in way.concat(rest)">
            <template v-for="at in [{ x: d.x + (d.turn === 90 ? 72 : d.turn === 270 ? -72 : 0), y: d.y + (d.turn === 0 ? -72 : d.turn === 180 ? 72 : 0) }]">
              ${disc("d", "at.x", "at.y").replaceAll("\n", "\n              ")}
            </template>
          </template>
        </svg>
        <p class="pe-plan-note">
          <theme-say en="The words say who belongs where." nb="Ordene sier hvem som hører til hvor." />
          <template v-if="props.findings.length">{{ " " }}<theme-say en="A number is a finding: a door left open to those outside it." nb="Et tall er et funn: en dør som sto åpen for dem utenfor." /></template>
          <template v-if="way.length">{{ " " }}<theme-say en="The line is the way we got in." nb="Streken er veien vi kom inn." /></template>
          <template v-for="unrated in [props.findings.filter((f) => ${wallOf("f")} < 0)]">
            <template v-if="unrated.length">{{ " " }}<theme-say :en="(unrated.length === 1 ? unrated[0].ref + ' has' : unrated.length + ' findings have') + ' no CVSS score, and so no door here.'" :nb="(unrated.length === 1 ? unrated[0].ref : unrated.length + ' funn') + ' har ingen CVSS-score, og derfor ingen dør her.'" /></template>
            <template v-for="more in [props.findings.length - unrated.length - way.length - rest.length]"><template v-if="more">{{ " " }}<theme-say :en="'There are ' + more + ' more doors than fit on the plan.'" :nb="'Det er ' + more + (more === 1 ? ' dør' : ' dører') + ' til, som ikke får plass her.'" /></template></template>
          </template>
        </p>
      </template></template>
    </template></template>
  </template>
</template>
`;

const cover = `<report-page kind="cover" class="pe-cover">
  <div class="pe-cover-top">
    <img v-if="cover.logo" :src="cover.logo" alt="" class="pe-logo" />
    <strong v-else>{{ tokens.identity.companyName }}</strong>
    <span v-if="cover.label">{{ cover.label.name }}</span>
  </div>
  <div class="pe-cover-title">
    <h1 :style="{ fontSize: round(s.titleSize * (doc.title.length > 70 ? 0.42 : doc.title.length > 44 ? 0.55 : doc.title.length > 24 ? 0.72 : 1), 1) + 'pt' }">{{ doc.title }}</h1>
    <p v-if="doc.subtitle">{{ doc.subtitle }}</p>
  </div>
  <!-- Without a CVSS vector no finding has a wall, and closed walls would say that nothing was found. -->
  <ol v-if="s.coverFindings && findings.length && !findings.some((f) => ${wallOf("f")} >= 0)" class="pe-tally">
    <li v-for="level in ['critical', 'high', 'medium', 'low', 'info'].filter((level) => findings.some((f) => f.severity === level))"><strong>{{ count(findings, (f) => f.severity === level) }}</strong> {{ t(level) }}</li>
  </ol>
  <div v-else class="pe-cover-plan">
    <theme-plan :findings="s.coverFindings ? findings : []" :path="s.coverFindings ? report.attackPaths[0] : null" />
  </div>
  <dl class="pe-cover-rows">
    <div v-for="r in cover.rows.filter((r) => !r.chip)">
      <dt>{{ r.label }}</dt>
      <dd>{{ r.value }}</dd>
    </div>
  </dl>
</report-page>
`;

/** How many there are of each severity, as a sentence. */
const counts = `<template v-for="parts in [['critical', 'high', 'medium', 'low', 'info'].map((level) => ({ level: level, n: count(findings, (f) => f.severity === level) })).filter((x) => x.n)]">{{ findings.length }} {{ findings.length === 1 && lang !== "nb" ? "finding" : lower(t("findings")) }}: <template v-for="(x, i) in parts">{{ i ? (i === parts.length - 1 ? (lang === "nb" ? " og " : " and ") : ", ") : "" }}{{ x.n }} {{ lang === "nb" ? { critical: x.n > 1 ? "kritiske" : "kritisk", high: x.n > 1 ? "høye" : "høyt", medium: "middels", low: x.n > 1 ? "lave" : "lavt", info: "til informasjon" }[x.level] : lower(t(x.level)) }}</template>.</template>\n`;

// 170 mm of corridor: a door for every step, and what lies behind the last.
const corridor = `<template v-for="steps in [props.path.steps.slice(0, 4)]">
  <template v-for="wide in [1500 / (steps.length + 1)]">
    <section class="pe-way">
      <h2>{{ props.path.title }}</h2>
      <svg class="pe-corridor" viewBox="0 0 1700 210" width="642" height="79" role="img" :aria-label="props.path.title">
        <rect x="200" y="15" width="1485" height="180" fill="var(--d-accent)" />
        <rect v-for="(step, i) in steps" :x="200 + wide * i" y="15" :width="1485 - wide * i" height="180" fill="#ffffff" fill-opacity="0.45" />
        <path d="M185 15H1700M185 195H1700M1685 15V195" stroke="var(--d-primary)" stroke-width="30" />
        <template v-for="x in steps.map((step, i) => 200 + wide * i)">
          <path :d="'M' + x + ' 15v48m0 84v48'" stroke="var(--d-primary)" stroke-width="30" />
          <path :d="'M' + (x + 69) + ' 63A84 84 0 0 1 ' + (x - 15) + ' 147'" fill="none" stroke="var(--d-primary)" stroke-width="3" />
          <path :d="'M' + (x - 15) + ' 59H' + (x + 69)" stroke="var(--d-primary)" stroke-width="9" />
        </template>
        <path :d="'M0 105H' + (200 + wide * steps.length + 90)" stroke="#ffffff" stroke-width="25" />
        <path :d="'M0 105H' + (200 + wide * steps.length + 90)" stroke="var(--d-secondary)" stroke-width="14" />
        <template v-for="(step, i) in steps">
          <template v-for="f in findings.filter((f) => f.ref === step.ref).slice(0, 1)">
            ${disc("f", "128 + wide * i", "105").replaceAll("\n", "\n            ")}
          </template>
        </template>
        <circle :cx="200 + wide * steps.length + 90" cy="105" r="44" fill="var(--d-secondary)" stroke="#ffffff" stroke-width="8" />
        <path :d="'M' + (275 + wide * steps.length) + ' 90l30 30m0 -30l-30 30'" stroke="#ffffff" stroke-width="10" stroke-linecap="round" />
      </svg>
      <ol :style="{ gridTemplateColumns: 'repeat(' + (steps.length + 1) + ', 1fr)' }">
        <li v-for="step in steps">{{ step.title }}</li>
        <li><strong>{{ props.path.outcome }}</strong></li>
      </ol>
      <p v-if="props.path.steps.length > 4"><theme-say en="The first four steps. The others are under the attack paths." nb="De fire første stegene. Resten står under angrepsveiene." /></p>
    </section>
  </template>
</template>
`;

const brief = `<div class="sk-page-body pe-brief">
  <h1 class="pe-title"><theme-say v-if="report.attackPaths.length" en="How we got in" nb="Slik kom vi inn" /><theme-say v-else en="What we found" nb="Dette fant vi" /></h1>
  <p class="pe-lead"><theme-counts /></p>
  <theme-corridor v-for="p in report.attackPaths.slice(0, 2)" :path="p" />
  <h2 class="pe-sub"><theme-say v-if="findings.length === 1" en="What to fix" nb="Dette må rettes" /><theme-say v-else-if="report.attackPaths.length" en="Close these doors first" nb="Lukk disse dørene først" /><theme-say v-else en="Fix these first" nb="Rett disse først" /></h2>
  <table class="pe-first">
    <colgroup><col style="width: 8%" /><col style="width: 62%" /><col style="width: 18%" /><col style="width: 12%" /></colgroup>
    <tbody>
      <tr v-for="f in findings.slice(0, report.attackPaths.length > 1 ? 3 : report.attackPaths.length ? 5 : 8)">
        <td class="pe-first-n"><theme-number :finding="f" /></td>
        <td class="pe-first-title"><div><strong>{{ f.title }}</strong></div><div v-if="f.cvss" class="pe-quiet"><theme-who :vector="f.cvss.vector" /></div></td>
        <td><div>{{ f.severityLabel }}</div><div v-if="report.sla[f.severity]" class="pe-quiet"><theme-say :en="'within ' + report.sla[f.severity] + ' days'" :nb="'innen ' + report.sla[f.severity] + ' dager'" /></div></td>
        <td class="pe-first-page"><template v-for="e in toc.filter((e) => e.title.startsWith(f.ref + ' ')).slice(0, 1)">{{ lower(t("page")) }} <span :data-for="e.id"></span></template></td>
      </tr>
    </tbody>
  </table>
  <dl class="pe-people">
    <div v-if="report.engagement.startDate"><dt>{{ t("testPeriod") }}</dt><dd>{{ formatDate(report.engagement.startDate) }}<template v-if="report.engagement.endDate">{{ " – " }}{{ formatDate(report.engagement.endDate) }}</template></dd></div>
    <div v-if="report.team.length"><dt>{{ t("team") }}</dt><dd>{{ report.team.slice(0, 5).map((x) => x.name).join(", ") }}</dd></div>
    <div v-if="s.statementEmail"><dt><theme-say en="Questions" nb="Spørsmål" /></dt><dd>{{ s.statementEmail }}</dd></div>
  </dl>
</div>
`;

// The number again, for tables: 8 mm.
const number = `<svg class="pe-number" viewBox="0 0 80 80" width="30" height="30" role="img" :aria-label="props.finding.ref">
  <circle cx="40" cy="40" r="40" :fill="'var(--d-sev-' + props.finding.severity + ')'" />
  <text x="40" y="54" text-anchor="middle" :fill="'var(--d-sev-' + props.finding.severity + '-on)'" font-family="var(--d-font-heading)" :font-size="props.finding.number > 99 ? 32 : 40" font-weight="800">{{ props.finding.number }}</text>
</svg>
`;

/** One metric of the vector, as an index into what it can say. */
const has = (...values: string[]) => `[${values.map((v) => `'/${v}'`).join(", ")}].some((v) => props.vector.includes(v))`;
const who = `<!-- Who can use a finding, from its CVSS vector. -->
<template v-for="wall in [['/PR:N', '/PR:L', '/PR:H'].findIndex((r) => props.vector.includes(r))]">
  <template v-if="wall >= 0">
    <template v-for="where in [['/AV:N', '/AV:A', '/AV:L', '/AV:P'].findIndex((r) => props.vector.includes(r))]">{{ (lang === "nb" ? ["Alle", "Alle med en konto", "Bare noen med særskilte rettigheter"] : ["Anybody", "Anybody with an account", "Only somebody with special rights"])[wall] }} {{ (lang === "nb" ? ["kan gjøre dette over nettverket", "på samme nettverk kan gjøre dette", "på selve maskinen kan gjøre dette", "med maskinen i hendene kan gjøre dette"] : ["can do this over the network", "on the same network can do this", "on the machine itself can do this", "with the machine in their hands can do this"])[where] }}.</template>
    <template v-for="victim in [${has("UI:R", "UI:P", "UI:A")}]">
      <template v-for="luck in [${has("AC:H", "AT:P")}]">
        <template v-if="victim && luck">{{ " " }}<theme-say en="It takes a victim who plays along, and the right conditions." nb="Det krever et offer som spiller med, og de rette forholdene." /></template>
        <template v-else-if="victim">{{ " " }}<theme-say en="It takes a victim who plays along." nb="Det krever et offer som spiller med." /></template>
        <template v-else-if="luck">{{ " " }}<theme-say en="It takes the right conditions." nb="Det krever de rette forholdene." /></template>
      </template>
    </template>
  </template>
</template>
`;

// 38 by 29 mm, beside a finding: the wall it opens, and where somebody has to stand.
const key = `<template v-for="wall in [${wallOf("props.finding")}]">
  <svg v-if="wall >= 0" class="pe-key" viewBox="0 0 380 290" width="144" height="110" role="img" :aria-label="(${ROOMS})[wall + 1]">
    <rect width="380" height="290" fill="var(--d-accent)" />
    <template v-for="(r, i) in [{ x: 92, y: 22, w: 266, h: 246 }, { x: 182, y: 60, w: 146, h: 170 }, { x: 260, y: 96, w: 46, h: 98 }]">
      <rect :x="r.x" :y="r.y" :width="r.w" :height="r.h" fill="#ffffff" fill-opacity="0.6" />
      <rect :x="r.x" :y="r.y" :width="r.w" :height="r.h" fill="none" stroke="var(--d-primary)" :stroke-width="i === wall ? 13 : 5" />
    </template>
    <template v-for="x in [[92, 182, 260][wall]]">
      <path :d="'M' + x + ' 122v46'" stroke="#ffffff" stroke-width="15" />
      <path :d="'M' + (x - 46) + ' 145h68'" stroke="var(--d-secondary)" stroke-width="9" />
      <path :d="'M' + (x + 15) + ' 128l19 17l-19 17z'" fill="var(--d-secondary)" />
      <circle :cx="x - 46" cy="145" r="15" fill="var(--d-secondary)" stroke="#ffffff" stroke-width="5" />
    </template>
  </svg>
</template>
`;

const finding = `<div class="pe-finding" :data-sev="finding.severity">
  <div class="pe-head" :data-plan="string(${wallOf("finding")} >= 0)" data-atom>
    <theme-key :finding="finding" />
    <div>
      <p v-if="finding.cvss && ${wallOf("finding")} >= 0" class="pe-who"><theme-who :vector="finding.cvss.vector" /></p>
      <dl class="pe-facts">
        <div v-if="finding.ratingNote"><dt>{{ t("rating") }}</dt><dd>{{ finding.ratingNote }}</dd></div>
        <div v-if="finding.affected.length"><dt>{{ t("affected") }}</dt><dd class="pe-mono">{{ finding.affected.slice(0, 6).join(", ") }}<template v-if="finding.affected.length > 6">, +{{ finding.affected.length - 6 }}</template></dd></div>
        <div v-for="x in finding.asked"><dt>{{ x.label }}</dt><dd>${ASKED_VALUE}</dd></div>
        <div v-if="finding.system"><dt>{{ t("system") }}</dt><dd>{{ finding.system }}</dd></div>
        <div v-if="finding.cwe"><dt>{{ t("cwe") }}</dt><dd>{{ finding.cwe }}</dd></div>
        <div v-if="finding.owasp"><dt>{{ t("owasp") }}</dt><dd>{{ finding.owasp }}</dd></div>
        <div v-if="finding.status"><dt>{{ t("status") }}</dt><dd>{{ finding.statusLabel }}</dd></div>
        <div v-if="finding.cvss"><dt>{{ t("cvss") }} {{ finding.cvss.version }}</dt><dd class="pe-mono">{{ finding.cvss.vector }}</dd></div>
      </dl>
    </div>
    <div class="pe-score">
      <strong v-if="finding.cvss">{{ finding.cvss.scoreText }}</strong>
      <span>{{ finding.severityLabel }}</span>
    </div>
  </div>
  <div v-for="part in [{ name: 'description', text: finding.description }, { name: 'impact', text: finding.impact }, { name: 'stepsToReproduce', text: finding.steps }].filter((x) => x.text)" class="pe-part">
    <h4>{{ t(part.name) }}</h4>
    <report-rich :content="part.text" />
  </div>
  <div v-if="finding.evidence.length" class="pe-part">
    <h4>{{ t("evidence") }}</h4>
    <theme-evidence />
  </div>
  <div v-if="finding.affected.length > 6" class="pe-part">
    <h4>{{ t("affected") }}</h4>
    <ul class="pe-mono"><li v-for="a in finding.affected">{{ a }}</li></ul>
  </div>
  <div v-if="finding.recommendation" class="pe-part pe-close">
    <h4>{{ t("recommendation") }}</h4>
    <report-rich :content="finding.recommendation" />
  </div>
  <div v-if="finding.references.length" class="pe-part">
    <h4>{{ t("references") }}</h4>
    <ul class="sk-c-refs">
      <li v-for="r in finding.references"><a v-if="r.url" :href="r.url">{{ r.text }}</a><template v-else>{{ r.text }}</template></li>
    </ul>
  </div>
  <div v-if="finding.retest" class="pe-part">
    <h4>{{ t("retest") }}</h4>
    <p class="sk-c-retest" :data-result="finding.retest.result"><strong>{{ t(finding.retest.passed ? "fixed" : "notFixed") }}.</strong> {{ t("retested") }}{{ finding.retest.dateText ? " " + finding.retest.dateText : "" }}{{ finding.retest.tester ? " " + t("by") + " " + finding.retest.tester : "" }}.</p>
    <report-rich :content="finding.retest.note" />
  </div>
</div>
`;

const statement = `<!-- Can be taken out of the report and shown to others: it says what was tested, not what was found where. -->
<div class="pe-statement-page">
  <strong class="pe-statement-from"><img v-if="tokens.identity.logo" :src="tokens.identity.logo" alt="" class="pe-logo" /><template v-else>{{ tokens.identity.companyName }}</template></strong>
  <h1>{{ s.statementTitle || (${say("Statement about a security test", "Erklæring om en sikkerhetstest")}) }}</h1>
  <template v-for="customer in [doc.customer || report.engagement.customer]">
    <p class="pe-statement-what">{{ tokens.identity.companyName || (${say("We", "Vi")}) }} {{ ${say("tested", "testet")} }} <strong>{{ report.systems.length ? report.systems.slice(0, 3).map((x) => x.name).join(", ") : doc.title }}</strong><template v-if="customer">{{ " for " }}<strong>{{ customer }}</strong></template><template v-if="report.engagement.startDate && report.engagement.endDate">{{ ${say(" from ", " fra ")} }}{{ formatDate(report.engagement.startDate) }} {{ ${say("to", "til")} }} {{ formatDate(report.engagement.endDate) }}</template>.</p>
  </template>
  <table v-if="findings.length">
    <thead><tr><th>{{ t("severity") }}</th><th>{{ ${say("Found", "Funnet")} }}</th><th v-if="findings.some((f) => ${fixed("f")})">{{ ${say("Fixed and tested again", "Rettet og testet på nytt")} }}</th></tr></thead>
    <tbody>
      <tr v-for="level in ['critical', 'high', 'medium', 'low', 'info']">
        <td>{{ t(level) }}</td>
        <td>{{ count(findings, (f) => f.severity === level) }}</td>
        <td v-if="findings.some((f) => ${fixed("f")})">{{ count(findings, (f) => f.severity === level && ${fixed("f")}) }}</td>
      </tr>
    </tbody>
  </table>
  <p v-else><theme-say en="The test found nothing to report." nb="Testen ga ingen funn." /></p>
  <p class="pe-statement-limits">{{ s.statementText || (${say("This page may be shown to others. It says what was tested and when, and how it stood on the date below. No test can promise that a system is without flaws.", "Denne siden kan vises til andre. Den sier hva som ble testet og når, og hvordan det sto til på datoen under. Ingen test kan love at et system er uten feil.")}) }}</p>
  <div class="pe-sign">
    <div class="pe-sign-line">
      <strong>{{ report.engagement.lead || doc.author }}</strong>
      <span>{{ tokens.identity.companyName }}</span>
      <a v-if="s.statementEmail" :href="'mailto:' + s.statementEmail">{{ s.statementEmail }}</a>
    </div>
    <dl>
      <div v-if="doc.date"><dt>{{ t("date") }}</dt><dd>{{ formatDate(doc.date) }}</dd></div>
      <div v-if="doc.reference"><dt>{{ t("reference") }}</dt><dd>{{ doc.reference }}</dd></div>
      <div v-if="doc.version"><dt>{{ t("version") }}</dt><dd>{{ doc.version }}</dd></div>
    </dl>
  </div>
</div>
`;

export const PERIMETER_THEME_CODE: ThemeCode = {
  format: THEME_CODE_FORMAT,
  templates: {
    document: `<theme-cover />

<report-page v-if="s.brief && findings.length">
  <theme-brief />
</report-page>

<report-flow v-if="s.contents && toc.length" kind="toc">
  <theme-contents />
</report-flow>

<report-flow>
  <report-body />
</report-flow>

<report-page v-if="s.statement" kind="cover" class="pe-statement">
  <theme-statement />
</report-page>
`,
    cover,
    plan,
    say: `{{ lang === "nb" ? props.nb : props.en }}\n`,
    brief,
    counts,
    corridor,
    number,
    who,
    key,
    contents: STANDARD_THEME_CODE.templates.contents!,
    finding,
    evidence: STANDARD_THEME_CODE.templates.evidence!,
    header: `<div class="sk-chrome sk-page-header pe-header">
  <strong>{{ tokens.identity.companyName }}</strong>
  <span></span>
  <span>{{ doc.title }}</span>
</div>
`,
    footer: `<div class="sk-chrome sk-page-footer pe-footer">
  <span>{{ doc.reference }}</span>
  <span>{{ doc.label }}</span>
  <span class="pe-page">{{ page.number }}</span>
</div>
`,
    statement,
  },
  styles: `/* Walls are thick and black, doors are gaps in them. */
.pe-cover, .pe-statement, .sk-page, .sk-prose { --pe-wall: 2.4mm; --pe-text: 138mm; }

/* Cover */
.pe-cover { color: var(--d-primary); background: var(--d-accent); font-family: var(--d-font-body); }
.pe-cover-top { position: absolute; inset: 14mm 14mm auto; display: flex; align-items: baseline; justify-content: space-between; gap: 10mm; font-size: 10pt; font-weight: 600; line-height: 1.3; }
.pe-cover-top strong { font-family: var(--d-font-heading); font-size: 15pt; font-weight: 850; letter-spacing: -0.02em; }
.pe-logo { display: block; height: var(--d-logo-h); max-width: 70mm; object-fit: contain; object-position: left center; }
.pe-cover-title { position: absolute; inset: 31mm 14mm auto; height: 72mm; overflow: hidden; }
.pe-cover-title h1 { margin: 0; font-family: var(--d-font-heading); font-weight: 900; line-height: 0.96; letter-spacing: -0.045em; word-spacing: 0.06em; text-wrap: balance; }
.pe-cover-title p { margin: 4.5mm 0 0; font-size: 16pt; font-weight: 500; line-height: 1.25; letter-spacing: -0.01em; }
.pe-cover-plan { position: absolute; inset: 104mm 0 auto; }
.pe-plan { display: block; width: 210mm; height: 150mm; }
.pe-tally { position: absolute; inset: 122mm 14mm auto; margin: 0; padding: 0; list-style: none; font-family: var(--d-font-heading); font-size: 40pt; font-weight: 900; line-height: 1; letter-spacing: -0.04em; word-spacing: 0.06em; }
.pe-tally li { display: flex; align-items: baseline; gap: 6mm; margin: 0; padding: 4mm 0 8mm; border-top: 3mm solid var(--d-primary); }
.pe-tally strong { min-width: 28mm; font-weight: 900; font-variant-numeric: tabular-nums; }
.pe-plan-note { max-width: 170mm; margin: 0 14mm; font-size: 9pt; font-weight: 500; line-height: 1.4; }
.pe-cover-rows { position: absolute; inset: auto 14mm 11mm; display: grid; grid-auto-flow: column; grid-auto-columns: auto; justify-content: space-between; gap: 6mm; margin: 0; font-size: 9pt; line-height: 1.35; }
.pe-cover-rows dd { margin: 0; font-weight: 750; }

/* The page after it */
.pe-brief { font-family: var(--d-font-body); color: var(--d-text); }
.pe-title, .sk-toc-title { margin: 0 0 4mm; font-family: var(--d-font-heading); font-size: 34pt; font-weight: 900; line-height: 1; letter-spacing: -0.04em; word-spacing: 0.06em; color: var(--d-heading); }
.pe-lead { margin: 0; font-size: 14pt; font-weight: 500; line-height: 1.35; color: var(--d-heading); }
.pe-way { margin: 9mm 0 0; }
.pe-way h2, .pe-sub { margin: 0 0 3mm; font-family: var(--d-font-heading); font-size: 14pt; font-weight: 800; line-height: 1.2; letter-spacing: -0.015em; color: var(--d-heading); text-wrap: balance; }
.pe-corridor { display: block; width: 100%; height: auto; }
.pe-way ol { display: grid; margin: 2.5mm 0 0; padding: 0 0 0 18.5mm; list-style: none; font-size: 10pt; line-height: 1.35; }
.pe-way li { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 4; margin: 0 5mm 0 0; text-wrap: balance; color: var(--d-heading); }
.pe-way > p { margin: 2mm 0 0 18.5mm; font-size: 9pt; color: var(--d-muted); }
.pe-sub { margin-top: 11mm; }
.pe-first { width: 100%; border-top: var(--pe-wall) solid var(--d-primary); border-collapse: separate; border-spacing: 0; font-size: 9.5pt; line-height: 1.35; }
.pe-first td { padding: 2.4mm 5mm 2.4mm 0; border-bottom: 0.75pt solid var(--d-primary); vertical-align: top; white-space: nowrap; }
.pe-quiet { color: var(--d-muted); }
.pe-first .pe-first-title { white-space: normal; }
.pe-first-title strong { display: block; text-wrap: balance; font-size: 10.5pt; font-weight: 750; color: var(--d-heading); }
.pe-first .pe-first-page { padding-right: 0; text-align: right; font-variant-numeric: tabular-nums; }
.pe-number { display: block; width: 8mm; height: 8mm; }

.pe-people { position: absolute; right: 0; bottom: 0; left: 0; display: flex; justify-content: space-between; gap: 8mm; margin: 0; font-size: 9pt; line-height: 1.4; }
.pe-people dt { color: var(--d-muted); }
.pe-people dd { margin: 0; font-weight: 750; color: var(--d-heading); }

/* Contents */
.sk-toc-title { margin-bottom: 8mm; }
.sk-toc-entry[data-level="1"] { margin-top: 0; padding: 2.6mm 0 1.6mm; border-top: 0.75pt solid var(--d-primary); font-family: var(--d-font-heading); font-size: 13pt; font-weight: 800; letter-spacing: -0.015em; color: var(--d-heading); }
.sk-toc-entry[data-level="2"] { margin: 0; padding: 0 0 1.6mm; font-size: 10pt; }

/* Body: a wall runs across the page before every main section, with a gap over its number. */
.sk-prose > :is(p, ul, ol:not(.sk-toc-list), h2, h3, h4, blockquote) { max-width: var(--pe-text); }
.sk-prose > h1 { --pe-hang: 15mm; position: relative; padding-top: 7mm; line-height: 1.02; }
.sk-prose > h1::before { content: ""; position: absolute; top: 0; right: calc(-1 * {{ tokens.page.margins.right }}mm); left: calc(-1 * {{ tokens.page.margins.left }}mm); height: var(--pe-wall); --pe-gap: {{ tokens.page.margins.left }}mm; background: linear-gradient(to right, var(--d-primary) calc(var(--pe-gap) - 1.5mm), transparent 0 calc(var(--pe-gap) + 9mm), var(--d-primary) 0); }
.sk-prose > h2 { --pe-hang: 13mm; line-height: 1.15; }
.sk-prose > :is(h1, h2) { word-spacing: 0.05em; }
.sk-prose > :is(h1, h2):has(.sk-hnum) { padding-left: var(--pe-hang); text-indent: calc(-1 * var(--pe-hang)); }
.sk-prose > :is(h1, h2) > .sk-hnum { display: inline-block; min-width: var(--pe-hang); margin: 0; text-indent: 0; }
.sk-prose > h1 > .sk-hnum { color: var(--d-heading); }
.sk-prose > .sk-cmp { margin-bottom: 5mm; }

.sk-prose .sk-callout:not([data-tone="success"], [data-tone="warning"], [data-tone="danger"]) { background: color-mix(in srgb, var(--d-accent) 26%, var(--d-bg)); }

/* A finding */
.pe-head { display: grid; grid-template-columns: minmax(0, 1fr) 27mm; gap: 6mm; align-items: start; margin: 4mm 0 5mm; font-family: var(--d-font-body); }
.pe-head[data-plan="true"] { grid-template-columns: 38mm minmax(0, 1fr) 27mm; }
.pe-key { display: block; width: 38mm; height: 29mm; }
.pe-who { margin: -0.8mm 0 3mm; font-size: 12.5pt; font-weight: 700; line-height: 1.28; letter-spacing: -0.012em; color: var(--d-heading); text-wrap: pretty; }
.pe-facts { margin: 0; font-size: 9pt; line-height: 1.4; }
.pe-facts > div { display: grid; grid-template-columns: 18mm minmax(0, 1fr); column-gap: 3mm; padding: 0.5mm 0; }
.pe-facts dt { color: var(--d-muted); }
.pe-facts dd { margin: 0; color: var(--d-heading); overflow-wrap: anywhere; }
.pe-mono { font-family: var(--d-font-mono); font-size: 7.5pt; line-height: 1.65; }
.pe-score { display: flex; flex-direction: column; justify-content: flex-end; box-sizing: border-box; min-height: 29mm; padding: 2.6mm; background: var(--d-sev); color: var(--d-sev-on); }
.pe-score strong { font-family: var(--d-font-heading); font-size: 36pt; font-weight: 900; line-height: 0.9; letter-spacing: -0.05em; }
.pe-score span { margin-top: 1.5mm; font-size: 9pt; font-weight: 700; line-height: 1.2; }
{{#each ["critical", "high", "medium", "low", "info"] as level}}
.pe-finding[data-sev="{{ level }}"] { --d-sev: var(--d-sev-{{ level }}); --d-sev-on: var(--d-sev-{{ level }}-on); }
{{/each}}
.pe-part { padding-top: 4.5mm; }
.pe-part[data-split="tail"], .pe-part[data-split="mid"] { padding-top: 0; }
.pe-part > :is(p, ul, ol) { max-width: var(--pe-text); }
.pe-part > :last-child { margin-bottom: 0; }
/* What a part is called is marked as with a pen. */
.pe-part > h4 { width: fit-content; margin: 0 0 2mm; padding: 0.4mm 1.6mm; background: var(--d-accent); font-family: var(--d-font-heading); font-size: 10pt; font-weight: 800; line-height: 1.35; letter-spacing: -0.005em; color: var(--d-primary); }
/* How to close the door: a room with its name in the wall. */
.pe-close { position: relative; margin-top: 8mm; padding: 6mm 6mm 5mm; border: var(--pe-wall) solid var(--d-primary); }
.pe-close[data-split] { padding: 5mm 6mm; }
.pe-close[data-split="head"] { border-bottom-width: 0; }
.pe-close[data-split="mid"] { margin-top: 0; border-width: 0 var(--pe-wall); }
.pe-close[data-split="tail"] { margin-top: 0; border-top-width: 0; }
.pe-close > h4 { position: absolute; top: calc(-0.5 * var(--pe-wall)); left: 4mm; margin: 0; padding: 0 2mm; background: var(--d-bg); font-size: 12pt; line-height: 1.2; transform: translateY(-50%); }

/* An attack path is the line of the plan. */
.sk-c-path-steps > li::before { background: var(--d-secondary); }
.sk-c-path .sk-c-path-n { border-color: var(--d-secondary); background: var(--d-bg); color: var(--d-heading); }
.sk-c-path .sk-c-path-end .sk-c-path-n { background: var(--d-secondary); }

.pe-header, .pe-footer { font-family: var(--d-font-body); }
.pe-header strong { font-weight: 800; color: var(--d-heading); }
.pe-header > :last-child, .pe-footer > :last-child { text-align: right; }
.pe-footer > :nth-child(2) { text-align: center; }
.pe-page { justify-self: end; min-width: 7mm; padding: 1mm 1.4mm; box-sizing: border-box; background: var(--d-primary); font-weight: 800; line-height: 1.2; color: {{ onColor(tokens.colors.primary) }}; font-variant-numeric: tabular-nums; }
.pe-footer > .pe-page { text-align: center; }

/* The statement: one room, with a door at the bottom to sign in. */
.pe-statement { color: var(--d-text); background: var(--d-bg); font-family: var(--d-font-body); }
.pe-statement-page { position: absolute; inset: 14mm; box-sizing: border-box; padding: 16mm 16mm 0; border: 3mm solid var(--d-primary); font-size: 10.5pt; line-height: 1.5; }
.pe-statement-from { font-family: var(--d-font-heading); font-size: 15pt; font-weight: 850; letter-spacing: -0.02em; color: var(--d-heading); }
.pe-statement-page h1 { margin: 24mm 0 9mm; font-family: var(--d-font-heading); font-size: 32pt; font-weight: 900; line-height: 1; letter-spacing: -0.04em; word-spacing: 0.06em; color: var(--d-heading); text-wrap: balance; }
.pe-statement-what { margin: 0; font-size: 15pt; line-height: 1.4; color: var(--d-heading); text-wrap: pretty; }
.pe-statement-what strong { font-weight: 750; }
.pe-statement-page table { width: 100%; margin: 10mm 0 0; border-collapse: collapse; font-size: 10pt; line-height: 1.35; font-variant-numeric: tabular-nums; }
.pe-statement-page :is(th, td) { padding: 1.9mm 5mm 1.9mm 0; border-bottom: 0.75pt solid var(--d-border); text-align: left; }
.pe-statement-page th { border-bottom: 0.75pt solid var(--d-primary); font-weight: 750; color: var(--d-heading); }
.pe-statement-limits { max-width: 118mm; margin: 9mm 0 0; white-space: pre-line; }
.pe-sign { position: absolute; right: 16mm; bottom: 12mm; left: 16mm; display: grid; grid-template-columns: 78mm auto; justify-content: space-between; align-items: end; font-size: 9.5pt; line-height: 1.45; }
.pe-sign-line { display: flex; flex-direction: column; padding-top: 2mm; border-top: 0.75pt solid var(--d-primary); }
.pe-sign strong { color: var(--d-heading); }
.pe-sign a { color: inherit; }
.pe-sign dl { margin: 0; }
.pe-sign dl > div { display: grid; grid-template-columns: 22mm auto; }
.pe-sign dt { color: var(--d-muted); }
.pe-sign dd { margin: 0; font-weight: 600; color: var(--d-heading); }
`,
  settings: {
    groups: [
      {
        section: "Brand",
        title: "Identity",
        icon: "stamp",
        description: "Your own firm: on the cover, on every page and on the statement.",
        fields: [{ token: "identity.companyName" }, { token: "identity.logo" }, { token: "identity.logoHeight" }],
      },
      {
        section: "Brand",
        title: "Colours",
        fields: [
          { token: "colors.accent", label: "Cover and markings" },
          { token: "colors.primary", label: "Walls" },
          { token: "colors.secondary", label: "The way in" },
          { token: "colors.heading" },
          { token: "colors.link" },
        ],
      },
      {
        title: "Cover",
        icon: "map",
        fields: [
          { key: "titleSize", label: "Title size", type: "number", default: 80, min: 32, max: 88, unit: "pt", help: "Long titles are set smaller by themselves." },
          { key: "coverFindings", label: "Findings on the plan", type: "boolean", default: true, help: "Turn it off when the cover may be seen by people who shouldn't know the result." },
          { token: "cover.showCustomer" },
          { token: "cover.showDate" },
          { token: "cover.showVersion" },
          { token: "cover.showAuthor" },
          { token: "cover.showReference" },
          { token: "cover.showLabel" },
        ],
      },
      {
        title: "Pages",
        icon: "panel-top",
        fields: [
          { key: "brief", label: "How we got in", type: "boolean", default: true, help: "One page after the cover: the way in, step by step, and what to fix first." },
          { key: "contents", label: "Table of contents", type: "boolean", default: true },
          { token: "page.h1NewPage" },
        ],
      },
      {
        title: "Statement",
        icon: "badge-check",
        description: "The last page. Your customer can show it to theirs: it says what was tested, without a word about where the flaws are.",
        fields: [
          { key: "statement", label: "Add the statement", type: "boolean", default: true },
          { key: "statementTitle", label: "Heading", type: "text", help: "Empty: “Statement about a security test”, in the report's language." },
          { key: "statementText", label: "Small print", type: "textarea", help: "Empty: that it may be shown to others, and that no test can promise a system without flaws." },
          { key: "statementEmail", label: "Email address", type: "text" },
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
