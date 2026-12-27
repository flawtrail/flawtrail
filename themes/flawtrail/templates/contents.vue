<div class="sk-toc-title" role="heading" aria-level="1">{{ t("contents") }}</div>
<ol class="sk-toc-list">
  <li v-for="e in toc" class="sk-toc-entry" :data-level="e.level">
    <a :href="e.href">
      <template v-for="state in [(e.level === 2 && findings.length < 150 ? findings.filter((f) => e.title.startsWith(f.ref + ' ')).slice(0, 1).map((f) => (f.status === 'resolved' || (f.retest && f.retest.passed) ? 'fixed' : ['in_progress', 'ready_for_retest'].includes(f.status) ? 'fixing' : ['risk_accepted', 'false_positive'].includes(f.status) ? 'kept' : 'found')) : [])[0] || 'none']"><span class="fl-stop" :data-state="state"></span></template>
      <span class="sk-toc-num">{{ e.number }}</span>
      <span class="sk-toc-text">{{ e.title }}</span>
      <span class="sk-toc-leader" aria-hidden="true"></span>
      <span class="sk-toc-page" :data-for="e.id"></span>
    </a>
  </li>
</ol>
