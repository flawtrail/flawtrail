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
  <p v-if="s.coverFindings && findings.length" class="fa-map-note"><theme-say en="Each number is a finding's CVSS score. The deeper it lies, the more serious it is." nb="Hvert tall er CVSS-poengsummen til et funn. Jo dypere det ligger, desto alvorligere er det." /> <theme-say v-if="report.attackPaths.length" en="The dashed line is an attack path." nb="Den stiplede linjen er en angrepsvei." /> <theme-say v-if="['info', 'low', 'medium', 'high', 'critical'].some((level) => count(findings, (f) => f.severity === level) > 11)" :en="'There are more findings than fit on the chart: ' + findings.length + ' in all.'" :nb="'Det er flere funn enn det er plass til på kartet: ' + findings.length + ' i alt.'" /></p>
  <dl class="fa-cover-rows">
    <div v-for="r in cover.rows">
      <dt>{{ r.label }}</dt>
      <dd>{{ r.value }}</dd>
    </div>
  </dl>
</report-page>
