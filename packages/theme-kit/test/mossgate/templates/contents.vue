<div class="sk-toc-title" role="heading" aria-level="1">{{ t("contents") }}</div>
<ol class="sk-toc-list">
  <li v-for="entry in toc" class="sk-toc-entry" :data-level="entry.level">
    <a :href="entry.href"><span class="sk-toc-text">{{ entry.title }}</span><span class="sk-toc-leader"></span><span class="sk-toc-page" :data-for="entry.id"></span></a>
  </li>
</ol>
