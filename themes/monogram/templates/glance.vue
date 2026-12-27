<svg class="mg-number" viewBox="0 0 210 297" width="105" height="148" preserveAspectRatio="xMidYMid slice" role="presentation" aria-label=" ">
  <text x="226" y="301" text-anchor="end" :fill="readable(mix(tokens.colors.primary, tokens.colors.background, 0.88), tokens.colors.background, 1.12)" font-family="var(--d-font-heading)" :font-size="findings.length > 99 ? 150 : findings.length > 9 ? 228 : 330" font-weight="800" letter-spacing="-8">{{ findings.length }}</text>
</svg>
<div class="sk-page-body mg-glance">
  <h1>{{ t("countFindings", { count: findings.length }) }}</h1>
  <template v-for="fixed in [count(findings, (f) => f.status === 'resolved' || (f.retest && f.retest.passed))]">
    <p class="mg-lead">{{ upper((['critical', 'high', 'medium', 'low', 'info'].map((level) => ({ level: level, n: count(findings, (f) => f.severity === level) })).filter((x) => x.n).map((x) => x.n + ' ' + lower(t(x.level))).join(', ')).slice(0, 1)) + (['critical', 'high', 'medium', 'low', 'info'].map((level) => ({ level: level, n: count(findings, (f) => f.severity === level) })).filter((x) => x.n).map((x) => x.n + ' ' + lower(t(x.level))).join(', ')).slice(1) }}.<template v-if="fixed">{{ " " }}{{ fixed === findings.length ? t("monogram.allFixed", { count: fixed }) : t("monogram.someFixed", { count: fixed }) }}</template></p>
  </template>
  <div class="mg-first">
    <h2>{{ t("monogram.first", { count: findings.length }) }}</h2>
    <table>
      <colgroup><col style="width: 19%" /><col style="width: 69%" /><col style="width: 12%" /></colgroup>
      <tbody>
        <tr v-for="f in findings.map((f) => ({ f: f, level: ['critical', 'high', 'medium', 'low', 'info'].indexOf(f.severity), score: f.cvss ? f.cvss.score : 0 })).sort((a, b) => a.level - b.level || b.score - a.score).map((x) => x.f).slice(0, 6)">
          <td><span class="sk-sev" :data-sev="f.severity">{{ f.severityLabel }}</span></td>
          <td><a :href="f.href">{{ f.title }}</a><p v-if="f.statusLabel">{{ f.statusLabel }}</p></td>
          <td class="mg-first-page"><template v-for="e in toc.filter((e) => e.title.startsWith(f.ref + ' ')).slice(0, 1)"><span :data-for="e.id"></span></template></td>
        </tr>
      </tbody>
    </table>
    <dl class="mg-about">
      <div v-if="report.engagement.startDate"><dt>{{ t("testPeriod") }}</dt><dd>{{ formatDate(report.engagement.startDate) }}<template v-if="report.engagement.endDate"> – {{ formatDate(report.engagement.endDate) }}</template></dd></div>
      <div v-if="report.systems.length"><dt>{{ t("system") }}</dt><dd>{{ report.systems.slice(0, 4).map((x) => x.name).join(", ") }}<template v-if="report.systems.length > 4">, +{{ report.systems.length - 4 }}</template></dd></div>
      <div v-if="report.team.length"><dt>{{ t("team") }}</dt><dd>{{ report.team.slice(0, 5).map((x) => x.name).join(", ") }}</dd></div>
    </dl>
  </div>
</div>
