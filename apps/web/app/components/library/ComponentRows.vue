<script setup lang="ts">
import type { MenuEntry } from "@flawtrail/ui";

// Components in the library, as a list or as cards. Choosing one shows it beside the list.
defineProps<{
  entries: LibraryEntry[];
  chosen: string | null;
  cards?: boolean;
  /** In a narrow list where the kind is known already. */
  compact?: boolean;
  /** How much is wrong with one that somebody is working on. */
  problems?: (c: LibraryEntry) => number;
  menu: (c: LibraryEntry) => MenuEntry[];
}>();
const emit = defineEmits<{ choose: [c: LibraryEntry]; open: [c: LibraryEntry] }>();
</script>

<template>
  <ul :class="cards ? 'grid gap-3 @xl/page:grid-cols-2' : 'flex flex-col'">
    <li
      v-for="c in entries"
      :key="c.key"
      :data-key="c.key"
      :class="[
        'group relative flex min-w-0 items-start gap-3 transition-colors focus-within:z-10',
        cards ? 'sk-card p-4' : 'rounded-xl border border-transparent px-3 py-3 [&:not(:last-child)]:mb-px',
        chosen === c.key ? '!border-accent bg-accent-soft' : cards ? 'hover:border-accent/60' : 'hover:bg-hover',
      ]"
    >
      <ComponentIcon :name="c.icon" :quiet="c.source === 'builtin'" />
      <div class="min-w-0 flex-1">
        <div class="flex min-h-6 items-center gap-2">
          <button
            type="button"
            class="min-w-0 text-left text-sm font-semibold text-ink outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-[var(--sk-focus)] [overflow-wrap:anywhere]"
            :aria-current="chosen === c.key ? 'true' : undefined"
            @click="emit('choose', c)"
            @dblclick="emit('open', c)"
          >
            {{ c.label }}
          </button>
          <span class="ml-auto flex shrink-0 items-center gap-1.5">
            <Badge v-if="c.own?.plugin" tone="muted" :title="$t('library.components.fromPlugin', { name: c.own.plugin })">{{ $t("library.components.plugin") }}</Badge>
            <Badge v-if="c.own && !c.own.enabled" tone="muted">{{ $t("app.common.off") }}</Badge>
            <span v-if="problems?.(c)" class="text-xs text-danger tabular-nums"><span aria-hidden="true">{{ problems(c) }}</span><span class="sr-only">{{ $t("themes.problems", { count: problems(c) }) }}</span></span>
            <Badge v-if="!compact" :tone="c.kind === 'override' ? 'accent' : 'muted'" :class="chosen === c.key && 'bg-panel!'">{{ $t(`library.components.kind.${c.kind}`) }}</Badge>
          </span>
        </div>
        <p :class="['mt-0.5 text-sm text-muted', compact ? 'truncate' : 'leading-relaxed [overflow-wrap:anywhere]']">{{ c.description || $t("library.components.noDescription") }}</p>
      </div>
      <Menu :items="menu(c)" placement="bottom-end">
        <Button size="sm" variant="ghost" square icon="ellipsis" class="relative -mr-1" :aria-label="$t('library.components.more', { name: c.label })" />
      </Menu>
    </li>
  </ul>
</template>
