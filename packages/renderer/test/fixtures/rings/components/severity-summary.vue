<figure class="rings">
  <svg viewBox="0 0 100 100" width="170" height="170" role="img" :aria-label="component.summary">
    <path v-if="!component.total" :d="arc(50, 50, 48, 0, 1, 48 - s.thick)" :fill="theme.border" />
    <path v-for="x in component.figures" :d="arc(50, 50, 48, x.from, x.to, 48 - s.thick)" :fill="x.color" stroke="#ffffff" stroke-width="0.8" />
    <text x="50" y="56" text-anchor="middle" font-size="20" font-weight="700" :fill="theme.heading">{{ component.total }}</text>
  </svg>
  <table>
    <colgroup><col style="width: 70%" /><col style="width: 30%" /></colgroup>
    <tr v-for="x in component.figures">
      <td><i :style="{ background: x.color }"></i>{{ x.label }}</td>
      <td class="n">{{ x.count }}</td>
    </tr>
  </table>
</figure>

<style>
.rings { display: flex; align-items: center; gap: 10mm; margin: 0; }
.rings svg { flex: none; }
table { width: 70mm; border-collapse: collapse; }
td { padding: 1.2mm 0; border-bottom: 0.5pt solid var(--d-border); }
.n { text-align: right; font-weight: 700; }
i { display: inline-block; width: 3mm; height: 3mm; margin-right: 2.5mm; border-radius: 50%; }
</style>
