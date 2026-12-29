<theme-cover />

<report-page v-if="sections.some(x => x.role === 'executive-summary')">
  <div class="sk-page-body">
    <report-body role="executive-summary" />
    <theme-key-figure label="Contrast on the cover" :value="contrast(tokens.colors.primary, onColor(tokens.colors.primary))" />
  </div>
</report-page>

<report-flow>
  <template v-for="x in sections">
    <report-body v-if="x.role !== 'executive-summary'" :section="x.id" />
  </template>
</report-flow>
