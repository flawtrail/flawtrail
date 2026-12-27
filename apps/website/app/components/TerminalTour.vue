<script setup lang="ts">
const at = ref(0);
const now = computed(() => SESSIONS[at.value]!);
</script>

<template>
  <div>
    <div role="group" aria-label="What you want to do" class="flex flex-wrap gap-2">
      <button
        v-for="(s, i) in SESSIONS"
        :key="s.does"
        type="button"
        :aria-pressed="i === at"
        :class="['h-10 rounded-lg border px-3.5 text-sm font-medium', i === at ? 'border-accent bg-accent-soft text-ink' : 'border-line bg-panel text-ink-2 hover:border-line-strong hover:text-ink']"
        @click="at = i"
      >
        {{ s.does }}
      </button>
    </div>
    <div class="mt-4 grid grid-cols-1 overflow-hidden rounded-xl border border-line lg:grid-cols-[minmax(0,1fr)_25rem]" aria-live="polite">
      <TerminalLines class="min-h-[12.5rem] lg:min-h-[22rem]" :steps="now.steps" label="What you type, and what the terminal says" />
      <div class="border-t border-line bg-panel px-5 py-5 max-lg:min-h-[23rem] lg:border-l lg:border-t-0">
        <h2 class="site-h3">{{ now.where }}</h2>
        <dl class="mt-2.5 divide-y divide-line text-sm">
          <div v-for="g in now.got" :key="g.title" class="grid grid-cols-[6.75rem_1fr] gap-x-4 py-2.5">
            <dt class="text-muted">{{ g.title }}</dt>
            <dd class="min-w-0 text-ink [overflow-wrap:anywhere]">{{ g.text }}</dd>
          </div>
        </dl>
      </div>
    </div>
  </div>
</template>
