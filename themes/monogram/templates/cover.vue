<report-page kind="cover" class="mg-cover">
  <theme-letter :at="107" :wide="210" :high="297" :size="1.3" />
  <div class="mg-cover-top">
    <template v-for="logo in [onColor(tokens.colors.primary) === '#ffffff' ? tokens.identity.logoInverse || tokens.identity.logo : tokens.identity.logo]">
      <img v-if="logo" :src="logo" alt="" class="mg-logo" />
      <strong v-else>{{ tokens.identity.companyName }}</strong>
    </template>
  </div>
  <div class="mg-cover-text">
    <h1 :style="{ fontSize: round(s.titleSize * (doc.title.length > 70 ? 0.56 : doc.title.length > 34 ? 0.74 : 1), 1) + 'pt' }">{{ doc.title }}</h1>
    <p v-if="doc.subtitle">{{ doc.subtitle }}</p>
    <dl>
      <div v-for="r in cover.rows">
        <dt>{{ r.label }}</dt>
        <dd>{{ r.value }}</dd>
      </div>
    </dl>
  </div>
</report-page>
