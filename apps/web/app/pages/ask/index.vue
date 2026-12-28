<script setup lang="ts">
import { askTitle } from "@flawtrail/core";
import { Button } from "@flawtrail/ui";

// Ask the security team for a test. ?again=<engagement> fills it in from the last
// one, ?request=<id> goes on with a draft or changes what was sent, and
// ?system=<id> starts with a system. ?preview=1 is for whoever sets it up.
const route = useRoute();
const router = useRouter();
const KEYS = ["request", "again", "system", "preview"] as const;
const asked = () => Object.fromEntries(KEYS.flatMap((k) => (typeof route.query[k] === "string" ? [[k, route.query[k] as string]] : [])));
const query = ref<Partial<Record<(typeof KEYS)[number], string>>>(asked());
const { data: form, error } = await useFetch<AskFormData>("/api/test-requests/form", { query, key: "ask-form" });
if (error.value) throw createError({ statusCode: error.value.statusCode ?? 500, statusMessage: error.value.statusMessage });

// The address follows a draft once there is one, so that the page can be loaded again. The form stays as it is.
let mine: string | null = null;
function kept(id: string) {
  mine = id;
  void router.replace({ query: { request: id } });
}
watch(() => route.query, () => {
  if (route.path === "/ask" && route.query.request !== mine) query.value = asked();
});

/** Another form, not the same one that was kept. */
const round = ref(0);
watch(form, () => round.value++);

const preview = computed(() => query.value.preview === "1");
const names = computed(() => form.value?.values.systemIds.flatMap((id) => form.value!.systems.find((s) => s.id === id)?.name ?? []) ?? []);
const title = computed(() => (form.value?.last ? `Request a new test of ${askTitle(names.value)}` : "Request a test"));
const description = computed(() => (form.value?.last ? "Filled in from the last test. Change what is different." : "Tell the security team what you need tested. You get an email when it is planned or if they have questions."));
useHead({ title: () => title.value });
</script>

<template>
  <PageBody width="xl">
    <PageHeader :title="title" :description="description">
      <Button v-if="preview" variant="secondary" icon="arrow-left" @click="navigateTo('/settings/asking')">Back to settings</Button>
    </PageHeader>
    <AskForm v-if="form" :key="round" :form="form" :preview="preview" @kept="kept" />
  </PageBody>
</template>
