<theme-cover />

<report-page v-if="s.list && findings.length > 1">
  <theme-list />
</report-page>

<report-flow v-if="s.contents && toc.length" kind="toc">
  <theme-contents />
</report-flow>

<report-flow>
  <report-body />
</report-flow>

<report-page v-if="s.back" kind="cover" class="st-back">
  <theme-back />
</report-page>
