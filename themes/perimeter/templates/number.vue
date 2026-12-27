<svg class="pe-number" viewBox="0 0 80 80" width="30" height="30" role="img" :aria-label="props.finding.ref">
  <circle cx="40" cy="40" r="40" :fill="'var(--d-sev-' + props.finding.severity + ')'" />
  <text x="40" y="54" text-anchor="middle" :fill="'var(--d-sev-' + props.finding.severity + '-on)'" font-family="var(--d-font-heading)" :font-size="props.finding.number > 99 ? 32 : 40" font-weight="800">{{ props.finding.number }}</text>
</svg>
