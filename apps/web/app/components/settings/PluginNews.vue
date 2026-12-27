<script setup lang="ts">
// What its maker says is new in a version: plain text, where lines that start
// with a dash are points.
const props = defineProps<{ notes: string }>();
const parts = computed(() => {
  const out: { points: boolean; lines: string[] }[] = [];
  for (const line of props.notes.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const points = /^[-*] /.test(line);
    if (out.at(-1)?.points !== points) out.push({ points, lines: [] });
    out.at(-1)!.lines.push(points ? line.slice(2) : line);
  }
  return out;
});
</script>

<template>
  <div class="flex flex-col gap-1 text-sm text-ink-2 [overflow-wrap:anywhere]">
    <template v-for="(part, i) in parts" :key="i">
      <ul v-if="part.points" class="list-disc space-y-0.5 pl-4 marker:text-muted"><li v-for="(line, n) in part.lines" :key="n">{{ line }}</li></ul>
      <template v-else><p v-for="(line, n) in part.lines" :key="n">{{ line }}</p></template>
    </template>
  </div>
</template>
