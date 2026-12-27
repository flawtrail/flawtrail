<report-page kind="cover" class="fl-cover" :data-tone="s.coverTone">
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
