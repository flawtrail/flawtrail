<template v-for="deep in [['info', 'low', 'medium', 'high', 'critical'].indexOf(props.severity)]">
  <svg class="fa-gauge" viewBox="0 0 380 490" width="144" height="185" role="img" :aria-label="props.label + (props.score ? ', ' + props.score : '')">
    <rect v-for="(level, i) in ['info', 'low', 'medium', 'high', 'critical']" x="0" :y="20 + 90 * i" width="86" height="90" :fill="i <= deep ? 'var(--d-sev-' + level + ')' : 'none'" stroke="var(--d-primary)" stroke-opacity="0.35" stroke-width="2" />
    <path :d="'M43 20V' + (65 + 90 * deep)" stroke="#ffffff" stroke-width="8" stroke-opacity="0.7" />
    <path :d="'M43 20V' + (65 + 90 * deep)" stroke="var(--d-primary)" stroke-width="3" />
    <path d="M0 20H86" stroke="var(--d-primary)" stroke-width="6" />
    <circle cx="43" :cy="65 + 90 * deep" r="17" fill="#ffffff" stroke="var(--d-primary)" stroke-width="7" />
    <text v-if="props.score" x="118" :y="75 + 90 * deep" fill="var(--d-heading)" font-family="var(--d-font-heading)" font-size="128" font-weight="500" letter-spacing="-4">{{ props.score }}</text>
    <text x="122" :y="(props.score ? 119 : 78) + 90 * deep" fill="var(--d-heading)" font-family="var(--d-font-heading)" font-style="italic" font-size="39">{{ props.label }}</text>
  </svg>
</template>
