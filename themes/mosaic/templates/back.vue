<div class="mo-back-grid">
  <div class="mo-back-title">
    <h1>{{ s.backTitle || t("covers.questions") }}</h1>
    <p>{{ s.backText || t("covers.ask") }}</p>
  </div>
  <div v-for="p in report.team.slice(0, 8)">
    <strong>{{ p.name }}</strong>
    <p v-if="p.role">{{ p.role }}</p>
    <p v-if="p.organisation">{{ p.organisation }}</p>
  </div>
  <div v-if="s.backEmail"><a :href="'mailto:' + s.backEmail">{{ s.backEmail }}</a></div>
  <div v-for="empty in [1, 2, 3, 4, 5, 6, 7, 8, 9].slice(min(8, report.team.length) + (s.backEmail ? 1 : 0))"></div>
</div>
