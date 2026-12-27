<svg class="fl-rail" viewBox="0 0 700 34" width="288" height="14" role="img" :aria-label="[t('open'), t('inProgress'), t('readyForRetest'), t('resolved')].join(', ')">
  <text v-for="(name, i) in [t('open'), t('inProgress'), t('readyForRetest'), t('resolved')]" :x="[5, 243, 457, 695][i]" y="25" :text-anchor="['start', 'middle', 'middle', 'end'][i]" fill="var(--d-muted)" font-family="var(--d-font-body)" font-size="26" font-weight="500">{{ name }}</text>
</svg>
