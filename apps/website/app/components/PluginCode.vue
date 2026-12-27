<script setup lang="ts">
// A function of the example plugin, as it is in the repository (content.ts takes it out of
// its file), and what is worth knowing about three of its lines.
defineProps<{ /** What the code is, for people who can't see it. */ label: string }>();
const t = useTexts("plugins");
const NOTES = ["secrets", "fetch", "comments"] as const;
const { data } = await useAsyncData("example-code", () => queryCollection("plugins").path("/plugins/example").select("lines", "source").first());
const marked = (line: string) => NOTES.some((n) => new RegExp(`flawtrail\\.(<[^>]+>)?${n}\\b`).test(line));
</script>

<template>
  <div v-if="data?.lines" class="grid items-start gap-x-10 gap-y-7 lg:grid-cols-[minmax(0,1fr)_18rem]">
    <pre class="overflow-x-auto rounded-xl border border-line bg-sunken py-4 font-mono text-[0.8125rem] leading-6 text-ink-2 focus-visible:outline-2 focus-visible:outline-accent" tabindex="0" role="region" :aria-label="label"><code class="hljs block w-max min-w-full"><!-- eslint-disable-next-line vue/no-v-html -- made from our own file while the pages are built --><span v-for="(l, i) in data.lines" :key="i" :class="['block min-h-6 px-5', marked(l) && 'bg-accent-soft']" v-html="l || '&nbsp;'" /></code></pre>
    <dl class="flex flex-col gap-5">
      <div v-for="name in NOTES" :key="name">
        <dt><code class="rounded-md bg-accent-soft px-1.5 py-0.5 font-mono text-[0.8125rem] text-accent">flawtrail.{{ name }}</code></dt>
        <dd class="mt-1.5 max-w-[42ch] text-body text-ink-2">{{ t(`notes.${name}`) }}</dd>
      </div>
    </dl>
  </div>
</template>
