<script setup lang="ts">
import type { NuxtError } from "#app";
import { Button } from "@flawtrail/ui";

// Instead of the whole page when it can't be shown: something that was deleted, that
// isn't for this person, or that went wrong. It fetches nothing it could fail on too.
const props = defineProps<{ error: NuxtError }>();
await useBrand().load();
usePageHead();

const kind = computed(() => (props.error.statusCode === 404 ? "missing" : props.error.statusCode === 403 ? "closed" : "broken"));
/** What the server says about it. An address that never was has nothing but a technical sentence, and so has a mistake of ours. */
const said = computed(() => (kind.value !== "broken" && !/^page not found/i.test(props.error.statusMessage ?? "") && errorMessage(props.error, "")) || $t(`app.error.${kind.value}.text`));
// Signed out in the meantime.
const signedOut = props.error.statusCode === 401;
onMounted(() => signedOut && clearError({ redirect: `/login?next=${encodeURIComponent(useRoute().fullPath)}` }));
useHead({ title: () => $t(`app.error.${kind.value}.title`), meta: [{ name: "robots", content: "noindex" }] });

const again = () => clearError();
const home = () => clearError({ redirect: "/" });
</script>

<template>
  <SignInFrame v-if="!signedOut" :title="$t(`app.error.${kind}.title`)" :description="said" guest>
    <div class="mt-7 flex flex-col gap-2">
      <Button v-if="kind === 'broken'" variant="primary" size="md" icon="rotate-ccw" class="w-full justify-center" @click="again">{{ $t("app.common.tryAgain") }}</Button>
      <Button as="a" href="/" :variant="kind === 'broken' ? 'secondary' : 'primary'" size="md" class="w-full justify-center" @click.prevent="home">{{ $t("app.error.home") }}</Button>
    </div>
  </SignInFrame>
</template>
