<script setup lang="ts">
// The frame around signing in: whose Flawtrail this is and one card on the fjord,
// or on the organisation's own picture. What it has to say stands in the card,
// where it can be read whatever the picture is.
defineProps<{
  title: string;
  description?: string;
  /** For somebody who won't sign in: without what the organisation says about that. */
  guest?: boolean;
}>();
const { brand } = useBrand();
</script>

<template>
  <main :class="['login', brand.accent && 'own-color']">
    <img v-if="brand.signInImage" :src="logoUrl(brand.signInImage)" alt="" class="absolute inset-0 size-full object-cover dark:brightness-75" />
    <FjordLandscape v-else class="landscape" preserveAspectRatio="xMidYMax slice" />
    <section class="relative w-full max-w-[420px]">
      <div v-if="!brand.signInImage" class="mb-7 flex justify-center"><AppLogo large /></div>
      <div class="rounded-3xl border border-line bg-panel p-6 shadow-[0_16px_65px_-25px_rgba(34,23,101,.25)] sm:p-9">
        <div v-if="brand.signInImage" class="mb-6 flex"><AppLogo large /></div>
        <h1 class="font-display text-[1.75rem] font-extrabold leading-tight tracking-[-0.04em]">{{ title }}</h1>
        <p v-if="description" class="mt-2 text-base text-muted">{{ description }}</p>
        <slot />
        <p v-if="brand.signInText && !guest" class="mt-6 border-t border-line pt-4 text-sm text-ink-2 [overflow-wrap:anywhere]">{{ brand.signInText }}</p>
      </div>
    </section>
  </main>
</template>

<style scoped>
.login {
  position: relative;
  display: grid;
  min-height: 100dvh;
  place-items: center;
  overflow: hidden;
  background: linear-gradient(#f7f7ff, #e2e2ff 70%);
  padding: 32px 20px clamp(100px, 25vh, 320px);
}
.dark .login { background: linear-gradient(#14152b, #28294f 70%); }
.login.own-color { background: linear-gradient(color-mix(in oklab, var(--sk-accent) 4%, white), color-mix(in oklab, var(--sk-accent) 17%, white) 70%); }
.dark .login.own-color { background: linear-gradient(color-mix(in oklab, var(--sk-accent) 7%, #0d0e16), color-mix(in oklab, var(--sk-accent) 21%, #0d0e16) 70%); }
.landscape {
  position: absolute;
  inset: auto 0 0;
  width: 100%;
  height: clamp(210px, 26.3vw, 52vh);
  mask-image: linear-gradient(transparent, black 32%);
}
.login :deep(.sk-input) { height: 44px; font-size: 1rem; }
.login :deep(.sk-label) { font-size: 0.8125rem; }
</style>
