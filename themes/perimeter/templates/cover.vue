<report-page kind="cover" class="pe-cover">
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
  <ol v-if="s.coverFindings && findings.length && !findings.some((f) => (f.cvss ? ['/PR:N', '/PR:L', '/PR:H'].findIndex((r) => f.cvss.vector.includes(r)) : -1) >= 0)" class="pe-tally">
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
