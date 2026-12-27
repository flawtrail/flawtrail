<svg class="fl-disc" viewBox="0 0 100 100" width="34" height="34" role="img" :aria-label="props.finding.ref">
  <circle cx="50" cy="50" :r="{ critical: 48, high: 43, medium: 38, low: 33, info: 29 }[props.finding.severity]" :fill="'var(--d-sev-' + props.finding.severity + ')'" />
  <text x="50" y="65" text-anchor="middle" :fill="'var(--d-sev-' + props.finding.severity + '-on)'" font-family="var(--d-font-heading)" :font-size="props.finding.number > 99 ? 28 : 40" font-weight="800">{{ props.finding.number }}</text>
</svg>
