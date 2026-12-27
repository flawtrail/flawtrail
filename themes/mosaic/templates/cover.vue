<report-page kind="cover" class="mo-cover">
  <template v-for="shown in [s.coverFindings ? findings.filter((f) => f.status !== 'false_positive') : []]">
    <template v-for="fixed in [count(shown, (f) => (f.status === 'resolved' || (f.retest && f.retest.passed) ? true : false))]">
      <theme-mosaic :findings="shown" :label="tokens.identity.companyName + (shown.length ? ': ' + ['critical', 'high', 'medium', 'low', 'info'].map((level) => ({ level: level, n: count(shown, (f) => f.severity === level) })).filter((x) => x.n).map((x) => x.n + ' ' + lower(t(x.level))).join(', ') : '')" />
      <div class="mo-cover-text">
        <h1 :style="{ fontSize: round(s.titleSize * (doc.title.length > 70 ? 0.56 : doc.title.length > 34 ? 0.74 : 1), 1) + 'pt' }">{{ doc.title }}</h1>
        <p v-if="doc.subtitle" class="mo-cover-sub">{{ doc.subtitle }}</p>
        <div class="mo-cover-foot">
          <img v-if="tokens.identity.logoInverse" :src="tokens.identity.logoInverse" alt="" class="mo-logo" />
          <p v-if="s.coverFindings">
            <template v-if="!shown.length">{{ t("covers.nothing") }}</template>
            <template v-else>
              {{ t("mosaic.legend", { count: shown.length }) }}
              <template v-if="fixed">{{ " " }}{{ t("mosaic.ring") }}</template>
            </template>
          </p>
        </div>
      </div>
      <dl v-if="cover.rows.length" class="mo-cover-rows">
        <div v-for="r in cover.rows">
          <dt>{{ r.label }}</dt>
          <dd>{{ r.value }}</dd>
        </div>
      </dl>
    </template>
  </template>
</report-page>
