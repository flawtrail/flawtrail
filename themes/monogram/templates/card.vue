<template v-for="colour in [(s.colouring === 'severity' ? tokens.severity[props.finding.severity] : { critical: mix(tokens.colors.primary, '#000000', 0.55), high: tokens.colors.primary, medium: mix(tokens.colors.primary, tokens.colors.background, 0.4), low: mix(tokens.colors.primary, tokens.colors.background, 0.7), info: mix(tokens.colors.primary, tokens.colors.background, 0.88) }[props.finding.severity])]">
  <template v-for="ink in [readable(onColor(colour), colour)]">
    <svg class="mg-card" viewBox="0 0 380 500" width="144" height="189" role="img" :aria-label="props.finding.severityLabel + (props.finding.cvss ? ', ' + props.finding.cvss.scoreText : '')">
      <rect width="380" height="500" :fill="colour" />
      <text x="196" y="508" text-anchor="middle" :fill="[s.colouring !== 'severity' && ['medium', 'low', 'info'].includes(props.finding.severity) ? mix(colour, tokens.colors.primary, 0.28) : mix(colour, ink, 0.15)].map((x) => readable(ink, x) === ink ? x : mix(colour, onColor(ink), 0.16))[0]" :font-family="fontStack(s.letterFont)" :font-size="letters(props.finding.severityLabel)[0] === 'M' ? 560 : 710" font-weight="800">{{ letters(props.finding.severityLabel)[0] }}</text>
      <text v-if="props.finding.cvss" x="30" y="420" :fill="ink" font-family="var(--d-font-heading)" font-size="104" font-weight="750" letter-spacing="-5">{{ props.finding.cvss.scoreText }}</text>
      <text x="33" y="465" :fill="ink" font-family="var(--d-font-heading)" font-size="35" font-weight="650" letter-spacing="-0.4">{{ props.finding.severityLabel }}</text>
    </svg>
  </template>
</template>
