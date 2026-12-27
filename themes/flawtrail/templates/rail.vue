<template v-for="state in [(props.finding.status === 'resolved' || (props.finding.retest && props.finding.retest.passed) ? 'fixed' : ['in_progress', 'ready_for_retest'].includes(props.finding.status) ? 'fixing' : ['risk_accepted', 'false_positive'].includes(props.finding.status) ? 'kept' : 'found')]">
  <template v-for="at in [state === 'fixed' ? 3 : max(0, ['in_progress', 'ready_for_retest'].indexOf(props.finding.status) + 1)]">
    <svg class="fl-rail" viewBox="0 0 700 60" width="288" height="25" role="img" :aria-label="props.finding.statusLabel || t('open')">
      <template v-if="state === 'kept'">
        <text x="76" y="40" fill="var(--d-heading)" font-family="var(--d-font-body)" font-size="29" font-weight="600">{{ props.finding.statusLabel }}</text>
      </template>
      <template v-else>
        <path d="M30 30H670" stroke="var(--d-border)" stroke-width="10" stroke-linecap="round" />
        <path v-if="at" :d="'M30 30H' + [30,243,457,670][at]" stroke="var(--d-primary)" stroke-width="10" stroke-linecap="round" />
        <circle v-for="(x, i) in [30,243,457,670]" :cx="x" cy="30" r="12" :fill="i < at ? 'var(--d-primary)' : 'var(--d-border)'" />
      </template>
      <circle :cx="[30,243,457,670][at]" cy="30" r="27" :fill="{ found: s.found, fixing: s.fixing, fixed: s.fixed, kept: '#7d8299' }[state]" stroke="#ffffff" stroke-width="5" />
      <path v-if="state === 'fixed'" :transform="'translate(' + [30,243,457,670][at] + ' 30) scale(25)'" d="M-0.4 0.04L-0.1 0.34L0.44 -0.3" fill="none" stroke="#ffffff" stroke-width="0.24" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  </template>
</template>
