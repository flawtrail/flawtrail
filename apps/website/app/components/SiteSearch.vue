<script setup lang="ts">
import { useEventListener } from "@vueuse/core";
import type { CommandItem } from "@flawtrail/ui";
import { SITE } from "#about";
import { search, type SearchIndex } from "#site/utils/search";

// Ctrl+K: every page, every guide and every plugin by name, and what is written in them.
const open = useSearch();
/** The palette and the texts come the first time, and not before. */
const wanted = ref(false);
const index = shallowRef<SearchIndex>({ plugins: [], sections: [] });
const loading = ref(false);
const query = ref("");

watch(open, async (is) => {
  if (!is || wanted.value) return;
  wanted.value = loading.value = true;
  try {
    index.value = await $fetch<SearchIndex>("/docs/search.json");
  } catch {
    wanted.value = false; // The names are there. The next time it opens, it asks again.
  }
  loading.value = false;
});
useEventListener("keydown", (e: KeyboardEvent) => {
  if (e.key.toLowerCase() !== "k" || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
  e.preventDefault();
  open.value = !open.value;
});

const go = (to: string) => () => void navigateTo(to, { external: to.startsWith("http") });
const PAGES: CommandItem[] = [
  ["/features", "Features", "layers", "What it does, from the first request to the last retest"],
  ["/features/asking", "Asking for a test", "clipboard", "Whoever has a system asks, and you plan it"],
  ["/features/findings", "Writing findings", "pencil-line", "Together, with proof, scores, attack paths and review"],
  ["/features/agents", "Scanners and AI agents", "bot", "They propose, a person decides"],
  ["/features/activity-log", "The activity log", "scroll-text", "Who ran what, and an answer to “was that you?”"],
  ["/features/your-own-tools", "Your own tools", "square-terminal", "Your terminal, Burp Suite, a pipeline, Python and Go"],
  ["/features/reports", "Reports", "file-text", "PDF and Word, in your own theme"],
  ["/features/report-security", "Keeping reports safe", "lock-keyhole", "Passwords, links that expire, and locked engagements"],
  ["/features/retests", "Fixes and retests", "repeat", "Deadlines, accepted risks and tested fixes"],
  ["/features/customers", "Testing for customers", "building-2", "Many in one place, with a wall between them"],
  ["/features/planning", "Planning and numbers", "calendar-days", "Who tests what, and whether it gets better"],
  ["/plugins", "All plugins", "blocks", "Tickets, messages, bug bounties, scanners and tools"],
  ["/vdp", "VDP page", "globe", "Where anyone can report a vulnerability to you"],
  ["/bug-bounty", "Bug bounty", "bug", "HackerOne and Bugcrowd, for programmes and for hunters"],
  ["/self-host", "Self-host", "server", "What it needs, and how to start"],
  ["/security", "Security", "shield-check", "How your findings are protected"],
  ["/why", `Why ${SITE.name}`, "scale", "What it is for, and what it isn't"],
  ["/docs", "All guides", "book-open", "Install, use and extend"],
  ["/changelog", "Changelog", "history", "What is new in each version"],
  [SITE.repository, "Source code", "code", "On GitHub"],
].map(([to, label, icon, detail]) => ({ id: to!, label: label!, icon, detail, group: "Pages", run: go(to!) }));

const names = computed<CommandItem[]>(() => [
  ...PAGES,
  ...guideGroups.flatMap((g) => g.links.map((l) => ({ id: l.to, label: l.label, icon: l.icon, detail: l.says, within: "Docs", group: g.title === "Plugins" ? "Plugin guides" : g.title, run: go(l.to) }))),
  ...index.value.plugins.map((p) => ({ id: p.to, label: p.name, icon: p.icon, detail: p.says, within: "Plugins", group: "Plugins", run: go(p.to) })),
]);
const texts = computed<CommandItem[]>(() => search(index.value.sections, query.value, 24).map((s) => ({ id: s.to, label: s.title, within: s.guide === s.title ? undefined : s.guide, detail: s.around, icon: "hash", group: "In the texts", run: go(s.to) })));
</script>

<template>
  <!-- What it finds is in English, whatever the page is. -->
  <LazyCommandPalette v-if="wanted || open" v-model:open="open" lang="en" :commands="names" :remote="texts" :remote-loading="loading" label="Search" placeholder="Search the website, the guides and the plugins" @query="(q) => (query = q)" />
</template>
