<!-- The same water from the side: a line dropped to every finding, and the sea floor that follows from them.
     With more than forty findings the floor alone says how many lie how deep. -->
<template v-for="shown in [findings.slice(0, 1000)]">
  <template v-for="wide in [1110 / shown.length]">
    <template v-for="marks in [shown.map((f, i) => ({ ref: f.ref, x: 290 + wide * (i + 0.5), y: 60 + 180 * (['info', 'low', 'medium', 'high', 'critical'].indexOf(f.severity) + min(0.8, max(0.3, f.cvss ? (f.cvss.score - [0, 0, 4, 7, 9][['info', 'low', 'medium', 'high', 'critical'].indexOf(f.severity)]) / [1, 4, 3, 2, 1][['info', 'low', 'medium', 'high', 'critical'].indexOf(f.severity)] : 0.5))) }))]">
      <svg class="fa-profile" viewBox="0 0 1700 980" width="642" height="370" role="img" :aria-label="lang === 'nb' ? 'Funnene etter hvor alvorlige de er' : 'The findings by how serious they are'">
        <template v-for="(level, i) in ['info', 'low', 'medium', 'high', 'critical']">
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
              <template v-for="end in [{ x: course[course.length - 1].x, y: 60 + 180 * (['info', 'low', 'medium', 'high', 'critical'].indexOf(p.severity) + 0.86) }]">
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
