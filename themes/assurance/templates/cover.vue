<report-page kind="cover" class="as-cover" :data-tone="s.coverTone">
  <div class="as-cover-top">
    <img v-if="s.coverTone === 'colour' && tokens.identity.logoInverse" :src="tokens.identity.logoInverse" alt="" class="as-logo" />
    <img v-else-if="s.coverTone !== 'colour' && tokens.identity.logo" :src="tokens.identity.logo" alt="" class="as-logo" />
    <strong v-else>{{ tokens.identity.companyName }}</strong>
    <span v-if="doc.label" class="as-label">{{ doc.label }}</span>
  </div>

  <div class="as-cover-title">
    <h1>{{ doc.title }}</h1>
    <p v-if="doc.subtitle">{{ doc.subtitle }}</p>
  </div>

  <theme-severity-strip v-if="s.coverFindings && findings.length" />

  <dl class="as-cover-meta">
    <div v-for="r in cover.rows.filter(x => !x.chip)">
      <dt>{{ r.label }}</dt>
      <dd>{{ r.value }}</dd>
    </div>
  </dl>
</report-page>
