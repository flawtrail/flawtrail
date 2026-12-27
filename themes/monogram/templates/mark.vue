<template v-for="mark in [letters(s.letter ? s.letter.trim() : upper(letters(tokens.identity.companyName.trim())[0] || '')).slice(0, 3)]">
  <svg class="mg-mark" viewBox="0 0 100 100" width="30" height="30" role="presentation" aria-label=" ">
    <rect width="100" height="100" :fill="tokens.colors.primary" />
    <text x="50" :y="mark.length > 1 ? 68 : 101" text-anchor="middle" :fill="readable(onColor(tokens.colors.primary), tokens.colors.primary)" :font-family="fontStack(s.letterFont)" :font-size="[118, 58, 41][mark.length - 1] * (mark.length === 1 && (mark.length > 2 ? 0.4 : mark.length > 1 ? 0.56 : ['M', 'W', '@', '%'].includes(mark[0]) || (mark[0] > 'Z' && mark[0] !== 'Ø') ? 0.8 : 1) < 1 ? 0.84 : 1)" font-weight="800">{{ mark.join("") }}</text>
  </svg>
</template>
