<report-page kind="cover" class="fa-cover">
  <div class="fa-map">
    <theme-chart :findings="s.coverFindings ? findings : []" :paths="s.coverFindings ? report.attackPaths : []" />
    <div class="fa-map-head">
      <img v-if="cover.logo" :src="cover.logo" alt="" class="fa-logo" />
      <strong v-else>{{ tokens.identity.companyName }}</strong>
      <h1 :style="{ fontSize: round(s.titleSize * (doc.title.length > 70 ? 0.55 : doc.title.length > 36 ? 0.75 : 1), 1) + 'pt' }">{{ doc.title }}</h1>
      <p v-if="doc.subtitle">{{ doc.subtitle }}</p>
    </div>
  </div>
  <p v-if="s.coverFindings && findings.length" class="fa-map-note">{{ t("fathom.depths") }} <template v-if="report.attackPaths.length">{{ t("fathom.path") }}</template> <template v-if="['info', 'low', 'medium', 'high', 'critical'].some((level) => count(findings, (f) => f.severity === level) > 11)">{{ t("fathom.tooMany", { count: findings.length }) }}</template></p>
  <dl class="fa-cover-rows">
    <div v-for="r in cover.rows">
      <dt>{{ r.label }}</dt>
      <dd>{{ r.value }}</dd>
    </div>
  </dl>
</report-page>
