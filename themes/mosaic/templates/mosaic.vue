<!-- Each word starts a row, and the dots go on where the last word ends. The squares are as large as the longest word and the number of findings let them be: a long word takes two rows when that makes them larger. Squares that are left over lie below, as on a page that isn't written full. Letters are smaller where one has something above it, such as an Å. -->
<template v-for="sheet in [[{ A4: [210, 297], A5: [148, 210], Letter: [215.9, 279.4] }[tokens.page.size]].map((p) => tokens.page.orientation === 'landscape' ? [p[1], p[0]] : p)[0]]">
<template v-for="deep in [sheet[1] - max(78, sheet[1] * 0.29)]">
<template v-for="words in [upper((s.word || tokens.identity.companyName).trim()).split(' ').filter((w) => w).slice(0, 12).map((w) => letters(w))]">
<template v-for="dots in [props.findings.map((f) => ({ level: f.severity, number: f.number, weight: [{ critical: [9, 9.5, 10], high: [7, 8, 8.9], medium: [4, 5.5, 6.9], low: [2, 3, 3.9], info: [1.3, 1.3, 1.3] }[f.severity]].map((r) => f.cvss ? max(r[0], min(r[2], f.cvss.score)) : r[1])[0], fixed: (f.status === 'resolved' || (f.retest && f.retest.passed) ? true : false) }))]">
<template v-for="grid in [[4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21].filter((n) => sheet[0] / n >= 14).map((n) => ({ across: n, size: sheet[0] / n, down: floor(deep / (sheet[0] / n)), named: sum(words, (w) => ceil(w.length / n)) * n - (words.length ? (n - (words[words.length - 1].length % n)) % n : 0) }))]">
<template v-for="g in [grid.find((x) => words.every((w) => w.length <= x.across || (s.halves && w.length >= (words.length === 1 ? 7 : 13) && ceil(w.length / 2) === x.across)) && x.named + dots.length <= x.across * x.down) || grid[grid.length - 1]]">
<template v-for="room in [max(0, g.across * g.down - g.named)]">
<template v-for="plain in [words.every((w) => w.every((c) => c <= 'Z' || ['Æ', 'Ø', 'Œ'].includes(c)))]">
  <svg class="mo-mosaic" :viewBox="'0 0 ' + round(sheet[0] * 10) + ' ' + round(g.size * g.down * 10)" :width="round(sheet[0] * 1.4)" :height="round(g.size * g.down * 1.4)" role="img" :aria-label="props.label">
    <template v-for="size in [g.size * 10]">
      <rect :width="round(sheet[0] * 10)" :height="round(size * g.down)" :fill="mix(tokens.colors.primary, '#0c0c14', onColor(tokens.colors.primary) === '#ffffff' ? 0.72 : 0.84)" />
      <path :d="[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20].filter((n) => n < g.across).map((n) => 'M' + round(n * size, 1) + ' 0V' + round(size * g.down, 1)).join('') + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20].filter((n) => n <= g.down).map((n) => 'M0 ' + round(n * size, 1) + 'H' + round(sheet[0] * 10)).join('')" fill="none" :stroke="mix(mix(tokens.colors.primary, '#0c0c14', onColor(tokens.colors.primary) === '#ffffff' ? 0.72 : 0.84), '#ffffff', 0.16)" stroke-width="5" />
      <template v-for="(word, w) in words">
        <template v-for="above in [sum(words.slice(0, w), (x) => ceil(x.length / g.across))]">
          <template v-for="(c, i) in word">
            <text v-if="above + floor(i / g.across) < g.down" :x="round((((c >= '֐' && c <= 'ࣿ') ? g.across - 1 - (i % g.across) : i % g.across) + 0.5) * size, 1)" :y="round((above + floor(i / g.across) + (plain ? 0.768 : 0.79)) * size, 1)" text-anchor="middle" fill="#ffffff" :font-family="fontStack(s.letterFont)" :font-size="round(size * (plain ? 0.75 : 0.66), 1)" font-weight="800">{{ c }}</text>
          </template>
        </template>
      </template>
      <template v-for="(d, i) in dots.slice(0, dots.length > room ? max(0, room - 1) : room).sort((a, b) => a.number - b.number)">
        <template v-for="r in [(d.weight * size * 0.04)]">
          <circle :cx="round(((words.length && (words[words.length - 1][0] >= '֐' && words[words.length - 1][0] <= 'ࣿ') ? g.across - 1 - ((g.named + i) % g.across) : (g.named + i) % g.across) + 0.5) * size, 1)" :cy="round((floor((g.named + i) / g.across) + 0.5) * size, 1)" :r="round(d.fixed ? r - min(size * 0.045, r * 0.5) / 2 : r, 1)" :fill="d.fixed ? 'none' : (s.colouring === 'severity' ? readable(tokens.severity[d.level], mix(tokens.colors.primary, '#0c0c14', onColor(tokens.colors.primary) === '#ffffff' ? 0.72 : 0.84)) : readable(onColor(tokens.colors.primary) === '#ffffff' ? mix(tokens.colors.primary, '#ffffff', 0.32) : tokens.colors.primary, mix(tokens.colors.primary, '#0c0c14', onColor(tokens.colors.primary) === '#ffffff' ? 0.72 : 0.84)))" :stroke="d.fixed ? (s.colouring === 'severity' ? readable(tokens.severity[d.level], mix(tokens.colors.primary, '#0c0c14', onColor(tokens.colors.primary) === '#ffffff' ? 0.72 : 0.84)) : readable(onColor(tokens.colors.primary) === '#ffffff' ? mix(tokens.colors.primary, '#ffffff', 0.32) : tokens.colors.primary, mix(tokens.colors.primary, '#0c0c14', onColor(tokens.colors.primary) === '#ffffff' ? 0.72 : 0.84))) : 'none'" :stroke-width="round(min(size * 0.045, r * 0.5), 1)" />
        </template>
      </template>
      <text v-if="room && dots.length > room" :x="round((g.across - 0.5) * size, 1)" :y="round((g.down - 0.4) * size, 1)" text-anchor="middle" fill="#ffffff" font-family="var(--d-font-heading)" :font-size="round(size * 0.3, 1)" font-weight="600">+{{ dots.length - room + 1 }}</text>
    </template>
  </svg>
</template>
</template>
</template>
</template>
</template>
</template>
</template>
</template>
