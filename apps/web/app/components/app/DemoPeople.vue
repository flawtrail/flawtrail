<script setup lang="ts">
import { Avatar, ErrorText, Icon } from "@flawtrail/ui";

// The way into a demo: choose who to be. A plain form, so the page that opens
// holds nothing of whoever somebody was before.
defineProps<{ people: { as: string; name: string; role: string; says: string }[]; next: string; error?: string }>();
</script>

<template>
  <SignInFrame title="Choose who to be" description="Each of them sees something else. There is nothing to sign up for.">
    <form method="post" action="/api/demo/enter" class="mt-6 grid gap-2">
      <input type="hidden" name="next" :value="next" />
      <button
        v-for="p in people"
        :key="p.as"
        type="submit"
        name="as"
        :value="p.as"
        class="group flex items-center gap-3 rounded-xl border border-line px-3 py-3 text-left transition-colors hover:border-accent hover:bg-accent-soft"
      >
        <Avatar :name="p.name" :size="38" class="shrink-0 self-start" aria-hidden="true" />
        <span class="min-w-0 flex-1">
          <span class="block text-base font-semibold leading-snug text-ink">{{ p.role }}</span>
          <span class="mt-0.5 block text-sm text-muted">{{ p.says }}</span>
        </span>
        <Icon name="chevron-right" :size="17" class="shrink-0 text-faint group-hover:text-accent" />
      </button>
    </form>
    <ErrorText v-if="error" class="mt-3">{{ error }}</ErrorText>
    <p class="mt-5 text-sm text-muted">Everyone shares this demo, and it starts over every night. Don't write anything real in it.</p>
  </SignInFrame>
</template>
