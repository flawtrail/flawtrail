<div class="sk-toc-title" role="heading" aria-level="1">{{ t("contents") }}</div>
<ol class="sk-toc-list">
  <li v-for="e in toc" class="sk-toc-entry" :data-level="e.level">
    <a :href="e.href">
      <span class="sk-toc-num">{{ e.number }}</span>
      <span class="sk-toc-text">{{ e.title }}</span>
      <template v-for="f in e.level === 2 && findings.length < 150 ? findings.filter((f) => e.title.startsWith(f.ref + ' ')).slice(0, 1) : []">{{ " " }}<span class="sk-sev" :data-sev="f.severity">{{ f.severityLabel }}</span></template>
      <span class="sk-toc-leader" aria-hidden="true"></span>
      <span class="sk-toc-page" :data-for="e.id"></span>
    </a>
  </li>
</ol>
