<report-page kind="cover" class="st-cover">
  <template v-for="shown in [s.coverFindings ? findings.filter((f) => f.status !== 'false_positive') : []]">
    <template v-for="fixed in [count(shown, (f) => (f.status === 'resolved' || (f.retest && f.retest.passed) ? true : false))]">
      <theme-bars :findings="shown" :short="s.coverFindings && !shown.length" :label="shown.length ? ['critical', 'high', 'medium', 'low', 'info'].map((level) => ({ level: level, n: count(shown, (f) => f.severity === level) })).filter((x) => x.n).map((x) => x.n + ' ' + lower(t(x.level))).join(', ') : tokens.identity.companyName" />
      <div class="st-cover-text">
        <h1 :style="{ fontSize: round(s.titleSize * (doc.title.length > 70 ? 0.54 : doc.title.length > 34 ? 0.72 : 1), 1) + 'pt' }">{{ doc.title }}</h1>
        <p v-if="doc.subtitle" class="st-cover-sub">{{ doc.subtitle }}</p>
        <div class="st-cover-from">
          <img v-if="cover.logo" :src="cover.logo" alt="" class="st-logo" />
          <strong v-else>{{ tokens.identity.companyName }}</strong>
          <p v-if="s.coverFindings" class="st-cover-note">
            <template v-if="!shown.length">{{ t("covers.nothing") }}</template>
            <template v-else>
              {{ t("stripes.legend", { count: shown.length }) }}
              <template v-if="fixed">{{ " " }}{{ fixed < shown.length ? t("stripes.someFixed", { count: fixed }) : t("stripes.allFixed") }}</template>
              <template v-if="shown.length > 80">{{ " " }}{{ t("stripes.most", { shown: 80, count: shown.length }) }}</template>
            </template>
          </p>
        </div>
        <dl class="st-cover-rows">
          <div v-for="r in cover.rows">
            <dt>{{ r.label }}</dt>
            <dd>{{ r.value }}</dd>
          </div>
        </dl>
      </div>
    </template>
  </template>
</report-page>
