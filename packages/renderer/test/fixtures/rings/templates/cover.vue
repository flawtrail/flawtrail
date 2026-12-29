<report-page kind="cover" class="rings-cover">
  <svg viewBox="0 0 100 100" width="260" height="260" role="presentation">
    <path v-for="(g, i) in groupBy(findings, 'severity')" :d="arc(50, 50, 48 - i * 9, 0, clamp(0.02, g.items.length / findings.length, 1), 42 - i * 9)" :fill="mix(tokens.colors.primary, '#ffffff', 0.35 + i * 0.12)" />
    <circle v-for="n in 12" :cx="point(50, 50, 49, n / 12).x" :cy="point(50, 50, 49, n / 12).y" r="0.6" fill="#ffffff" />
  </svg>
  <h1 :style="{ fontSize: fitSize(doc.title, 480, 46, 24) + 'pt' }">{{ doc.title }}</h1>
  <p>{{ tokens.identity.companyName }}</p>
</report-page>
