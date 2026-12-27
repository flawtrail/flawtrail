<!-- The plan. Doors on the way in stand on the left, where the way comes from. -->
<template v-for="steps in [(props.path ? props.path.steps : []).map((x) => x.ref)]">
  <template v-for="placed in [[0, 1, 2].map((w) => props.findings.filter((f) => (f.cvss ? ['/PR:N', '/PR:L', '/PR:H'].findIndex((r) => f.cvss.vector.includes(r)) : -1) === w))]">
    <template v-for="ways in [placed.map((list, w) => list.filter((f) => steps.includes(f.ref)).slice(0, 3).map((f, i) => ({ ref: f.ref, wall: w, number: f.number, severity: f.severity, x: [[{x:420,y:980,turn:270},{x:420,y:840,turn:270},{x:420,y:700,turn:270}],[{x:930,y:740,turn:270},{x:930,y:880,turn:270},{x:930,y:1020,turn:270}],[{x:1440,y:880,turn:270},{x:1440,y:740,turn:270},{x:1440,y:1010,turn:270}]][w][i].x, y: [[{x:420,y:980,turn:270},{x:420,y:840,turn:270},{x:420,y:700,turn:270}],[{x:930,y:740,turn:270},{x:930,y:880,turn:270},{x:930,y:1020,turn:270}],[{x:1440,y:880,turn:270},{x:1440,y:740,turn:270},{x:1440,y:1010,turn:270}]][w][i].y, turn: 270 })))]"><template v-for="way in [ways[0].concat(ways[1], ways[2])]">
      <template v-for="others in [placed.map((list, w) => list.filter((f) => !way.some((d) => d.ref === f.ref)).slice(0, [22,12,3][w]).map((f, i) => ({ ref: f.ref, wall: w, number: f.number, severity: f.severity, x: [[{x:940,y:140,turn:0},{x:1950,y:660,turn:90},{x:1130,y:1370,turn:180},{x:1510,y:140,turn:0},{x:1950,y:1020,turn:90},{x:1700,y:1370,turn:180},{x:560,y:140,turn:0},{x:1950,y:300,turn:90},{x:750,y:1370,turn:180},{x:1320,y:140,turn:0},{x:1950,y:840,turn:90},{x:1860,y:1370,turn:180},{x:1860,y:140,turn:0},{x:1950,y:1200,turn:90},{x:1320,y:1370,turn:180},{x:750,y:140,turn:0},{x:1950,y:480,turn:90},{x:560,y:1370,turn:180},{x:1700,y:140,turn:0},{x:1510,y:1370,turn:180},{x:1130,y:140,turn:0},{x:940,y:1370,turn:180}],[{x:1225,y:310,turn:0},{x:1810,y:750,turn:90},{x:1415,y:1240,turn:180},{x:1605,y:310,turn:0},{x:1810,y:1110,turn:90},{x:1035,y:1240,turn:180},{x:1035,y:310,turn:0},{x:1810,y:570,turn:90},{x:1605,y:1240,turn:180},{x:1415,y:310,turn:0},{x:1810,y:930,turn:90},{x:1225,y:1240,turn:180}],[{x:1525,y:480,turn:0},{x:1670,y:1015,turn:90},{x:1525,y:1090,turn:180}]][w][i].x, y: [[{x:940,y:140,turn:0},{x:1950,y:660,turn:90},{x:1130,y:1370,turn:180},{x:1510,y:140,turn:0},{x:1950,y:1020,turn:90},{x:1700,y:1370,turn:180},{x:560,y:140,turn:0},{x:1950,y:300,turn:90},{x:750,y:1370,turn:180},{x:1320,y:140,turn:0},{x:1950,y:840,turn:90},{x:1860,y:1370,turn:180},{x:1860,y:140,turn:0},{x:1950,y:1200,turn:90},{x:1320,y:1370,turn:180},{x:750,y:140,turn:0},{x:1950,y:480,turn:90},{x:560,y:1370,turn:180},{x:1700,y:140,turn:0},{x:1510,y:1370,turn:180},{x:1130,y:140,turn:0},{x:940,y:1370,turn:180}],[{x:1225,y:310,turn:0},{x:1810,y:750,turn:90},{x:1415,y:1240,turn:180},{x:1605,y:310,turn:0},{x:1810,y:1110,turn:90},{x:1035,y:1240,turn:180},{x:1035,y:310,turn:0},{x:1810,y:570,turn:90},{x:1605,y:1240,turn:180},{x:1415,y:310,turn:0},{x:1810,y:930,turn:90},{x:1225,y:1240,turn:180}],[{x:1525,y:480,turn:0},{x:1670,y:1015,turn:90},{x:1525,y:1090,turn:180}]][w][i].y, turn: [[{x:940,y:140,turn:0},{x:1950,y:660,turn:90},{x:1130,y:1370,turn:180},{x:1510,y:140,turn:0},{x:1950,y:1020,turn:90},{x:1700,y:1370,turn:180},{x:560,y:140,turn:0},{x:1950,y:300,turn:90},{x:750,y:1370,turn:180},{x:1320,y:140,turn:0},{x:1950,y:840,turn:90},{x:1860,y:1370,turn:180},{x:1860,y:140,turn:0},{x:1950,y:1200,turn:90},{x:1320,y:1370,turn:180},{x:750,y:140,turn:0},{x:1950,y:480,turn:90},{x:560,y:1370,turn:180},{x:1700,y:140,turn:0},{x:1510,y:1370,turn:180},{x:1130,y:140,turn:0},{x:940,y:1370,turn:180}],[{x:1225,y:310,turn:0},{x:1810,y:750,turn:90},{x:1415,y:1240,turn:180},{x:1605,y:310,turn:0},{x:1810,y:1110,turn:90},{x:1035,y:1240,turn:180},{x:1035,y:310,turn:0},{x:1810,y:570,turn:90},{x:1605,y:1240,turn:180},{x:1415,y:310,turn:0},{x:1810,y:930,turn:90},{x:1225,y:1240,turn:180}],[{x:1525,y:480,turn:0},{x:1670,y:1015,turn:90},{x:1525,y:1090,turn:180}]][w][i].turn })))]"><template v-for="rest in [others[0].concat(others[1], others[2])]">
        <svg class="pe-plan" viewBox="0 0 2100 1500" width="400" height="286" role="img" :aria-label="lang === 'nb' ? 'En plantegning med funnene som åpne dører' : 'A floor plan with the findings as open doors'">
          <rect width="2100" height="1500" fill="var(--d-accent)" />
          <rect x="420" y="140" width="1530" height="1230" fill="#ffffff" fill-opacity="0.55" stroke="none" />
          <rect x="420" y="140" width="1530" height="1230" fill="none" stroke="var(--d-primary)" stroke-width="30" />
          <rect x="930" y="310" width="880" height="930" fill="#ffffff" fill-opacity="0.6" stroke="none" />
          <rect x="930" y="310" width="880" height="930" fill="none" stroke="var(--d-primary)" stroke-width="30" />
          <rect x="1440" y="480" width="230" height="610" fill="#ffffff" fill-opacity="1" stroke="none" />
          <rect x="1440" y="480" width="230" height="610" fill="none" stroke="var(--d-primary)" stroke-width="30" />
          <template v-for="rooms in [[lang === 'nb' ? 'Alle' : 'Anybody', lang === 'nb' ? 'Brukere' : 'Users', lang === 'nb' ? 'Administratorer' : 'Administrators', lang === 'nb' ? 'Ingen' : 'Nobody']]">
            <text x="140" y="305" fill="var(--d-primary)" font-family="var(--d-font-heading)" font-size="53" font-weight="800" letter-spacing="-1">{{ rooms[0] }}</text>
            <text x="465" y="305" fill="var(--d-primary)" font-family="var(--d-font-heading)" font-size="53" font-weight="800" letter-spacing="-1">{{ rooms[1] }}</text>
            <text x="975" y="475" fill="var(--d-primary)" font-family="var(--d-font-heading)" font-size="53" font-weight="800" letter-spacing="-1">{{ rooms[2] }}</text>
            <text x="1474" y="632" fill="var(--d-primary)" font-family="var(--d-font-heading)" font-size="45" font-weight="800" letter-spacing="-1">{{ rooms[3] }}</text>
          </template>
          <!-- Somebody who got further than the next wall in one go walks through that wall. -->
          <template v-for="(d, i) in way">
            <path v-for="w in [0, 1, 2].filter((w) => w < d.wall && w > (i ? way[i - 1].wall : -1))" :d="'M' + [420,930,1440][w] + ' ' + (d.y - 30) + 'v60'" stroke="#ffffff" stroke-width="32" />
          </template>
          <g v-for="d in way.concat(rest)" :transform="'translate(' + d.x + ' ' + d.y + ') rotate(' + d.turn + ')'">
            <path d="M-42 0H42" stroke="#ffffff" stroke-width="32" />
            <path d="M42 0A84 84 0 0 1 -42 84" fill="none" stroke="var(--d-primary)" stroke-width="3" />
            <path d="M-42 -15V84" stroke="var(--d-primary)" stroke-width="9" />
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
              <circle :cx="at.x" :cy="at.y" r="36" :fill="'var(--d-sev-' + d.severity + ')'" stroke="#ffffff" stroke-width="7" />
              <text :x="at.x" :y="at.y + 13" text-anchor="middle" :fill="'var(--d-sev-' + d.severity + '-on)'" font-family="var(--d-font-heading)" :font-size="d.number > 99 ? 28 : 38" font-weight="800">{{ d.number }}</text>
            </template>
          </template>
        </svg>
        <p class="pe-plan-note">
          <theme-say en="The words say who belongs where." nb="Ordene sier hvem som hører til hvor." />
          <template v-if="props.findings.length">{{ " " }}<theme-say en="A number is a finding: a door left open to those outside it." nb="Et tall er et funn: en dør som sto åpen for dem utenfor." /></template>
          <template v-if="way.length">{{ " " }}<theme-say en="The line is the way we got in." nb="Streken er veien vi kom inn." /></template>
          <template v-for="unrated in [props.findings.filter((f) => (f.cvss ? ['/PR:N', '/PR:L', '/PR:H'].findIndex((r) => f.cvss.vector.includes(r)) : -1) < 0)]">
            <template v-if="unrated.length">{{ " " }}<theme-say :en="(unrated.length === 1 ? unrated[0].ref + ' has' : unrated.length + ' findings have') + ' no CVSS score, and so no door here.'" :nb="(unrated.length === 1 ? unrated[0].ref : unrated.length + ' funn') + ' har ingen CVSS-score, og derfor ingen dør her.'" /></template>
            <template v-for="more in [props.findings.length - unrated.length - way.length - rest.length]"><template v-if="more">{{ " " }}<theme-say :en="'There are ' + more + ' more doors than fit on the plan.'" :nb="'Det er ' + more + (more === 1 ? ' dør' : ' dører') + ' til, som ikke får plass her.'" /></template></template>
          </template>
        </p>
      </template></template>
    </template></template>
  </template>
</template>
