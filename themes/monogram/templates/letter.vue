<template v-for="mark in [letters(s.letter ? s.letter.trim() : upper(letters(tokens.identity.companyName.trim())[0] || '')).slice(0, 3)]">
  <template v-for="ink in [readable(onColor(tokens.colors.primary), tokens.colors.primary)]">
    <svg class="mg-letter" :viewBox="'0 0 ' + props.wide + ' ' + props.high" :width="props.wide * props.size" :height="props.high * props.size" :preserveAspectRatio="tokens.page.orientation === 'landscape' ? 'xMidYMid meet' : 'xMidYMid slice'" role="presentation" aria-label=" ">
      <rect :width="props.wide" :height="props.high" :fill="tokens.colors.primary" />
      <text :x="props.at" :y="props.high * (mark.length > 1 ? 0.67 + 0.345 * (mark.length > 2 ? 0.4 : mark.length > 1 ? 0.56 : ['M', 'W', '@', '%'].includes(mark[0]) || (mark[0] > 'Z' && mark[0] !== 'Ø') ? 0.8 : 1) : 1.015)" text-anchor="middle" :fill="[mix(tokens.colors.primary, ink, 0.15)].map((x) => readable(ink, x) === ink ? x : mix(tokens.colors.primary, onColor(ink), 0.16))[0]" :font-family="fontStack(s.letterFont)" :font-size="round(props.high * 1.35 * (mark.length > 2 ? 0.4 : mark.length > 1 ? 0.56 : ['M', 'W', '@', '%'].includes(mark[0]) || (mark[0] > 'Z' && mark[0] !== 'Ø') ? 0.8 : 1), 1)" font-weight="800" :letter-spacing="mark.length > 1 ? round(props.high * -0.03, 1) : 0">{{ mark.join("") }}</text>
    </svg>
  </template>
</template>
