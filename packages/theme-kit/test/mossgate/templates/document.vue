<report-page kind="cover" class="mo-cover">
  <img v-if="cover.logo" :src="cover.logo" alt="" width="160" height="40" />
  <h1>{{ doc.title }}</h1>
  <p>{{ s.motto }}</p>
  <theme-key-figure :label="t('findings')" :figure="findings.length" />
</report-page>

<report-flow v-if="toc.length" kind="toc">
  <theme-contents />
</report-flow>

<report-flow>
  <report-body />
</report-flow>
