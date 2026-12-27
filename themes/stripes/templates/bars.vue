<!-- The stripes, side by side from the left edge. Without findings to show, it is one as wide as the page. -->
<template v-for="shown in [props.findings.filter((f) => f.status !== 'false_positive').map((f) => ({ f: f, level: ['critical', 'high', 'medium', 'low', 'info'].indexOf(f.severity), score: f.cvss ? f.cvss.score : 0 })).sort((a, b) => a.level - b.level || b.score - a.score).map((x) => x.f).slice(0, 80).sort((a, b) => a.number - b.number).map((f) => ({ level: f.severity, wide: [{ critical: [9, 9.5, 10], high: [7, 8, 8.9], medium: [4, 5.5, 6.9], low: [2, 3, 3.9], info: [1.3, 1.3, 1.3] }[f.severity]].map((r) => f.cvss ? max(r[0], min(r[2], f.cvss.score)) : r[1])[0], short: props.short || (f.status === 'resolved' || (f.retest && f.retest.passed) ? true : false) }))]">
  <template v-for="gap in [min(50, 700 / max(1, shown.length))]">
    <template v-for="unit in [[sum(shown, (x) => x.wide)].map((all) => all < 11 ? 165 : (2100 - gap * (shown.length - 1)) / all)[0]]">
      <svg class="st-bars" viewBox="0 0 2100 1860" :width="props.small ? 72 : 500" :height="props.small ? 16 : 270" preserveAspectRatio="none" :role="props.label ? 'img' : 'presentation'" :aria-label="props.label || ' '">
        <rect v-if="!shown.length" width="2100" :height="props.short ? 780 : 1860" :fill="tokens.colors.primary" />
        <rect v-for="(x, i) in shown" :x="round(sum(shown.slice(0, i), (y) => y.wide) * unit + gap * i, 1)" y="0" :width="round(x.wide * unit, 1)" :height="x.short ? 780 : 1860" :fill="s.colouring === 'severity' ? (x.short ? mix(tokens.severity[x.level], tokens.colors.background, 0.55) : tokens.severity[x.level]) : (x.short ? mix(tokens.colors.primary, tokens.colors.background, 0.55) : tokens.colors.primary)" />
      </svg>
    </template>
  </template>
</template>
