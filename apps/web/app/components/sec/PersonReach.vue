<script setup lang="ts">
import { Button, Icon, toast } from "@flawtrail/ui";

// How to reach somebody: a click writes or calls, the button beside it copies.
const props = defineProps<{ reach: { email: string; phone: string } }>();
const ways = computed(() => [
  { icon: "mail", copy: $t("app.person.copyEmail"), copied: $t("app.person.emailCopied"), value: props.reach.email, href: `mailto:${props.reach.email}` },
  ...(props.reach.phone ? [{ icon: "phone", copy: $t("app.person.copyPhone"), copied: $t("app.person.phoneCopied"), value: props.reach.phone, href: `tel:${props.reach.phone.replace(/[^+\d]/g, "")}` }] : []),
]);
async function copy(w: { copied: string; value: string }) {
  await navigator.clipboard.writeText(w.value);
  toast.success(w.copied);
}
</script>

<template>
  <ul>
    <li v-for="w in ways" :key="w.icon" class="flex items-center gap-1 rounded-md pr-0.5 hover:bg-hover">
      <a :href="w.href" class="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-sm text-ink-2 hover:text-ink"><Icon :name="w.icon" :size="14" class="shrink-0 text-muted" /><TechText :text="w.value" class="min-w-0" /></a>
      <Button variant="ghost" size="xs" square icon="copy" :aria-label="w.copy" @click="copy(w)" />
    </li>
  </ul>
</template>
