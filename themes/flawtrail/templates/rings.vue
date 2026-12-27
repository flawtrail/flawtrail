<template v-for="deep in [['info', 'low', 'medium', 'high', 'critical'].indexOf(props.finding.severity)]">
  <svg class="fl-rings" viewBox="0 0 300 300" width="113" height="113" role="img" :aria-label="props.finding.severityLabel">
    <circle v-for="n in 5" cx="150" cy="150" :r="172 - n * 27" fill="none" stroke="var(--d-border)" stroke-width="3" />
    <circle cx="150" cy="150" :r="37 + 27 * deep" :fill="'var(--d-sev-' + props.finding.severity + ')'" />
    <text v-if="props.finding.cvss" x="150" y="169" text-anchor="middle" :fill="'var(--d-sev-' + props.finding.severity + '-on)'" font-family="var(--d-font-heading)" :font-size="deep ? 58 : 40" font-weight="800">{{ props.finding.cvss.scoreText }}</text>
  </svg>
</template>
