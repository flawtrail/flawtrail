<div class="sk-page-body mo-overview">
  <h1>{{ t("countFindings", { count: findings.length }) }}</h1>
  <template v-for="fixed in [count(findings, (f) => (f.status === 'resolved' || (f.retest && f.retest.passed) ? true : false))]">
    <p class="mo-lead">{{ t("mosaic.larger") }}<template v-if="fixed">{{ " " }}{{ fixed > 1 && fixed === findings.length ? t("mosaic.allFixed") : t("mosaic.ringsFixed", { count: fixed }) }}</template></p>
  </template>
  <template v-for="field in [[[{ A4: [210, 297], A5: [148, 210], Letter: [215.9, 279.4] }[tokens.page.size]].map((p) => tokens.page.orientation === 'landscape' ? [p[1], p[0]] : p)[0]].map((p) => [p[0] - tokens.page.margins.left - tokens.page.margins.right, p[1] - tokens.page.margins.top - tokens.page.margins.bottom - 62])[0]]">
  <template v-for="grid in [[5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20].filter((n) => n === 5 || field[0] / n >= 11).map((n) => ({ each: n - 2, size: field[0] / n }))]">
  <template v-for="g in [grid.find((x) => sum(['critical', 'high', 'medium', 'low', 'info'], (level) => max(1, ceil(count(findings, (f) => f.severity === level) / x.each))) * x.size <= field[1]) || grid[grid.length - 1]]">
  <template v-for="rows in [['critical', 'high', 'medium', 'low', 'info'].flatMap((level) => [findings.filter((f) => f.severity === level)].flatMap((list) => list.length ? list.filter((f, i) => i % g.each === 0).map((f, i) => ({ level: level, n: list.length, first: i === 0, list: list.slice(i * g.each, (i + 1) * g.each) })) : [{ level: level, n: 0, first: true, list: [] }]))]">
    <table :data-small="string(g.size < 17)">
      <colgroup><col :style="{ width: round(200 / (g.each + 2), 3) + '%' }" /><col v-for="x in [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17].slice(0, g.each)" :style="{ width: round(100 / (g.each + 2), 3) + '%' }" /></colgroup>
      <tbody>
        <tr v-for="row in rows.slice(0, max(5, floor(field[1] / g.size)))" :style="{ height: round(g.size, 2) + 'mm' }">
          <th><template v-if="row.first"><strong>{{ row.n }}</strong>{{ " " }}<span>{{ t(row.level) }}</span></template></th>
          <td v-for="x in [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17].slice(0, g.each)"><template v-for="f in row.list.slice(x, x + 1)"><theme-tile :finding="f" :size="round(g.size * 3)" :named="g.size < 22" /><a :href="f.href" :data-fixed="string((f.status === 'resolved' || (f.retest && f.retest.passed) ? true : false))">{{ f.ref }}</a></template></td>
        </tr>
      </tbody>
    </table>
  </template>
  </template>
  </template>
  </template>
  <dl class="mo-about">
    <div v-if="report.engagement.startDate"><dt>{{ t("testPeriod") }}</dt><dd>{{ formatDate(report.engagement.startDate) }}<template v-if="report.engagement.endDate"> – {{ formatDate(report.engagement.endDate) }}</template></dd></div>
    <div v-if="report.systems.length"><dt>{{ t("system") }}</dt><dd>{{ report.systems.slice(0, 4).map((x) => x.name).join(", ") }}<template v-if="report.systems.length > 4">, +{{ report.systems.length - 4 }}</template></dd></div>
    <div v-if="report.team.length"><dt>{{ t("team") }}</dt><dd>{{ report.team.slice(0, 5).map((x) => x.name).join(", ") }}</dd></div>
  </dl>
</div>
