<theme-cover />

<report-page v-if="s.glance && findings.length" class="mg-glance-page">
  <theme-glance />
</report-page>

<report-flow v-if="s.contents && toc.length" kind="toc">
  <theme-contents />
</report-flow>

<report-flow>
  <report-body />
</report-flow>

<report-page v-if="s.back" kind="cover" class="mg-back">
  <theme-back />
</report-page>
