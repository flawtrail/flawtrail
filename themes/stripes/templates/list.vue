<div class="sk-page-body st-list-page">
  <template v-for="fixed in [count(findings, (f) => (f.status === 'resolved' || (f.retest && f.retest.passed) ? true : false))]">
    <h1 class="st-title">{{ !fixed ? t("countFindings", { count: findings.length }) : fixed === findings.length ? t("stripes.titleAll", { count: fixed }) : t("stripes.titleSome", { findings: t("countFindings", { count: findings.length }), count: fixed }) }}</h1>
  </template>
  <p v-if="findings.length > 1" class="st-lead">{{ upper((['critical', 'high', 'medium', 'low', 'info'].map((level) => ({ level: level, n: count(findings, (f) => f.severity === level) })).filter((x) => x.n).map((x) => x.n + ' ' + lower(t(x.level))).join(', ')).slice(0, 1)) + (['critical', 'high', 'medium', 'low', 'info'].map((level) => ({ level: level, n: count(findings, (f) => f.severity === level) })).filter((x) => x.n).map((x) => x.n + ' ' + lower(t(x.level))).join(', ')).slice(1) }}.</p>
  <table class="st-list">
    <colgroup><col style="width: 88%" /><col style="width: 12%" /></colgroup>
    <tbody>
      <tr v-for="f in findings.map((f) => ({ f: f, level: ['critical', 'high', 'medium', 'low', 'info'].indexOf(f.severity), score: f.cvss ? f.cvss.score : 0 })).sort((a, b) => a.level - b.level || b.score - a.score).map((x) => x.f).slice(0, 8)" :data-sev="f.severity">
        <td>
          <template v-for="fixed in [(f.status === 'resolved' || (f.retest && f.retest.passed) ? true : false)]"><span class="st-stripe" :data-short="string(fixed)" :style="{ height: round([{ critical: [9, 9.5, 10], high: [7, 8, 8.9], medium: [4, 5.5, 6.9], low: [2, 3, 3.9], info: [1.3, 1.3, 1.3] }[f.severity]].map((r) => f.cvss ? max(r[0], min(r[2], f.cvss.score)) : r[1])[0] * 1.25, 1) + 'mm', background: s.colouring === 'severity' ? (fixed ? mix(tokens.severity[f.severity], tokens.colors.background, 0.55) : tokens.severity[f.severity]) : (fixed ? mix(tokens.colors.primary, tokens.colors.background, 0.55) : tokens.colors.primary) }"></span></template>
          <a :href="f.href">{{ f.title }}</a>
          <p>{{ f.severityLabel }}{{ f.cvss ? " " + f.cvss.scoreText : "" }}<template v-if="f.statusLabel">, {{ lower(f.statusLabel) }}</template></p>
        </td>
        <td class="st-list-page-no"><template v-for="e in toc.filter((e) => e.title.startsWith(f.ref + ' ')).slice(0, 1)"><span :data-for="e.id"></span></template></td>
      </tr>
    </tbody>
  </table>
  <p v-if="findings.length > 8" class="st-more">{{ t("stripes.most", { shown: 8, count: findings.length }) }} {{ t("covers.allInReport") }}</p>
  <dl class="st-about">
    <div v-if="report.engagement.startDate"><dt>{{ t("testPeriod") }}</dt><dd>{{ formatDate(report.engagement.startDate) }}<template v-if="report.engagement.endDate"> – {{ formatDate(report.engagement.endDate) }}</template></dd></div>
    <div v-if="report.systems.length"><dt>{{ t("system") }}</dt><dd>{{ report.systems.slice(0, 4).map((x) => x.name).join(", ") }}<template v-if="report.systems.length > 4">, +{{ report.systems.length - 4 }}</template></dd></div>
    <div v-if="report.team.length"><dt>{{ t("team") }}</dt><dd>{{ report.team.slice(0, 5).map((x) => x.name).join(", ") }}</dd></div>
  </dl>
</div>
