<theme-cover />

<report-page v-if="s.brief && findings.length">
  <theme-brief />
</report-page>

<report-flow v-if="s.contents && toc.length" kind="toc">
  <theme-contents />
</report-flow>

<report-flow>
  <report-body />
</report-flow>

<report-page v-if="s.statement" kind="cover" class="pe-statement">
  <theme-statement />
</report-page>
