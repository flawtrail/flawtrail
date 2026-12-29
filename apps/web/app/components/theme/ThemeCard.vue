<script setup lang="ts">
import { useIntersectionObserver } from "@vueuse/core";
import { Button, Icon } from "@flawtrail/ui";

// A theme someone could use, with two pages of a report in it. The pages are
// drawn when the card comes into view.
const props = defineProps<{
  name: string;
  by: string;
  description: string;
  look: () => ThemeLook | Promise<ThemeLook>;
  /** The themes here that came from it. */
  installed?: { id: string; name: string }[];
  /** It was here, and somebody archived it. */
  archived?: boolean;
  /** Why it can't be added. */
  refused?: string;
  busy?: boolean;
}>();
const emit = defineEmits<{ open: []; add: []; restore: [] }>();
/** What somebody made from it goes by a name of its own. */
const added = computed(() => props.installed?.find((t) => t.name === props.name) ?? props.installed?.[0]);

const card = useTemplateRef<HTMLElement>("card");
const pages = shallowRef<ThemeLook | null>(null);
const problem = ref("");
const { stop } = useIntersectionObserver(
  card,
  async ([e]) => {
    if (!e?.isIntersecting) return;
    stop();
    try {
      [pages.value] = await Promise.all([props.look(), import("./ThemePages.vue")]);
    } catch (err) {
      problem.value = errorMessage(err, "This theme couldn't be fetched.");
    }
  },
  { rootMargin: "200px" },
);
</script>

<template>
  <li ref="card" class="sk-card relative flex min-w-0 flex-col overflow-hidden transition-shadow focus-within:shadow-float hover:shadow-float">
    <div class="relative h-56 overflow-hidden border-b border-line bg-sunken px-6 pt-5">
      <LazyThemePages v-if="pages" :look="pages" brief />
      <p v-else-if="problem" class="grid h-full place-items-center pb-5 text-center text-sm text-muted">{{ problem }}</p>
      <div v-else class="flex gap-3" aria-hidden="true"><span v-for="n in 2" :key="n" class="aspect-[210/297] flex-1 bg-white/80 dark:bg-white/20" /></div>
    </div>
    <div class="flex flex-1 flex-col gap-1.5 p-4 [overflow-wrap:anywhere]">
      <h3 class="font-semibold text-ink">
        <button type="button" class="text-left outline-none after:absolute after:inset-0 after:rounded-[inherit] focus-visible:after:ring-2 focus-visible:after:ring-[var(--sk-focus)]" @click="emit('open')">{{ name }}</button>
      </h3>
      <p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">{{ by }} <slot /></p>
      <p class="line-clamp-3 text-sm leading-relaxed text-ink-2">{{ description }}</p>
      <div class="relative mt-auto flex min-h-8 w-fit max-w-full items-center pt-1.5">
        <NuxtLink v-if="added" :to="`/settings/themes/${added.id}`" class="flex min-h-6 items-center gap-1 rounded-sm text-xs font-medium text-success hover:underline">
          <Icon name="circle-check" :size="13" />{{ added.name === name ? "Added" : `Added as ${added.name}` }}
        </NuxtLink>
        <Button v-else-if="archived" size="sm" variant="secondary" icon="archive-restore" :loading="busy" :aria-label="`Restore ${name}`" @click="emit('restore')">Restore</Button>
        <p v-else-if="refused" class="text-xs text-muted">{{ refused }}</p>
        <Button v-else size="sm" variant="secondary" icon="plus" :loading="busy" :aria-label="`Add ${name}`" @click="emit('add')">Add</Button>
      </div>
    </div>
  </li>
</template>
