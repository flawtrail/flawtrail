<template v-for="wall in [(props.finding.cvss ? ['/PR:N', '/PR:L', '/PR:H'].findIndex((r) => props.finding.cvss.vector.includes(r)) : -1)]">
  <svg v-if="wall >= 0" class="pe-key" viewBox="0 0 380 290" width="144" height="110" role="img" :aria-label="([lang === 'nb' ? 'Alle' : 'Anybody', lang === 'nb' ? 'Brukere' : 'Users', lang === 'nb' ? 'Administratorer' : 'Administrators', lang === 'nb' ? 'Ingen' : 'Nobody'])[wall + 1]">
    <rect width="380" height="290" fill="var(--d-accent)" />
    <template v-for="(r, i) in [{ x: 92, y: 22, w: 266, h: 246 }, { x: 182, y: 60, w: 146, h: 170 }, { x: 260, y: 96, w: 46, h: 98 }]">
      <rect :x="r.x" :y="r.y" :width="r.w" :height="r.h" fill="#ffffff" fill-opacity="0.6" />
      <rect :x="r.x" :y="r.y" :width="r.w" :height="r.h" fill="none" stroke="var(--d-primary)" :stroke-width="i === wall ? 13 : 5" />
    </template>
    <template v-for="x in [[92, 182, 260][wall]]">
      <path :d="'M' + x + ' 122v46'" stroke="#ffffff" stroke-width="15" />
      <path :d="'M' + (x - 46) + ' 145h68'" stroke="var(--d-secondary)" stroke-width="9" />
      <path :d="'M' + (x + 15) + ' 128l19 17l-19 17z'" fill="var(--d-secondary)" />
      <circle :cx="x - 46" cy="145" r="15" fill="var(--d-secondary)" stroke="#ffffff" stroke-width="5" />
    </template>
  </svg>
</template>
