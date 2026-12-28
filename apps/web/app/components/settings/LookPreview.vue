<script setup lang="ts">
import { DEFAULT_ACCENT, lookVars, type Look } from "@flawtrail/core";
import { Icon, ProductMark } from "@flawtrail/ui";

// What a look that isn't saved yet makes of the app and the sign-in page, in
// the light or the dark appearance.
const props = defineProps<{
  look: Look;
  mode: "light" | "dark";
  title: string;
  signInText: string;
  /** Ids of what was uploaded. */
  pictures: { logo?: string; logoDark?: string; icon?: string; signIn?: string };
  showSignIn?: boolean;
}>();

const vars = computed(() => lookVars(props.look, props.mode));
const menuDark = computed(() => props.mode === "dark" || props.look.menu !== "light");
const src = (id: string) => `/api/assets/${id}`;
const icon = computed(() => (props.pictures.icon ? src(props.pictures.icon) : "/favicon.svg"));
/** The logo for a light or a dark background; one on a white plate when there is none for dark. */
function logo(dark: boolean) {
  const { logo: light, logoDark } = props.pictures;
  const id = dark ? (logoDark ?? light) : (light ?? logoDark);
  return id ? { src: src(id), plate: dark && !logoDark } : null;
}
const tinted = computed(() => props.look.accent !== DEFAULT_ACCENT);
</script>

<template>
  <figure>
    <div :class="['overflow-hidden rounded-xl border border-line bg-bg font-sans text-sm text-ink', mode]" :style="vars.page">
      <div class="flex h-8 items-end bg-sunken px-2 text-xs">
        <span class="flex h-6.5 max-w-44 items-center gap-1.5 rounded-t-sm bg-panel px-2 text-ink-2"><img :src="icon" alt="" class="size-3.5 shrink-0 object-contain" /><span class="truncate">{{ showSignIn ? "Sign in" : "Findings" }} · {{ title }}</span></span>
      </div>

      <div v-if="showSignIn" class="relative grid h-60 place-items-center overflow-hidden px-4" :class="tinted ? 'bg-accent-soft' : mode === 'dark' ? 'bg-[#1c1d38]' : 'bg-[#eeeeff]'">
        <img v-if="pictures.signIn" :src="src(pictures.signIn)" alt="Your sign-in picture" :class="['absolute inset-0 size-full object-cover', mode === 'dark' && 'brightness-75']" />
        <FjordLandscape v-else class="absolute inset-x-0 bottom-0 h-20 w-full [mask-image:linear-gradient(transparent,black_32%)]" :tint="tinted" preserveAspectRatio="xMidYMax slice" />
        <div class="relative w-full max-w-52 rounded-2xl border border-line bg-panel p-3.5">
          <div class="mb-2.5 flex h-6 items-center gap-1.5">
            <img v-if="logo(mode === 'dark')" :src="logo(mode === 'dark')!.src" alt="Your logo" :class="['max-h-6 max-w-32 object-contain', logo(mode === 'dark')!.plate && 'rounded-sm bg-white p-0.5']" />
            <template v-else><img v-if="pictures.icon" :src="icon" alt="" class="size-5 shrink-0 object-contain" /><ProductMark v-else :size="22" /><span class="truncate font-display text-base font-extrabold tracking-[-0.05em]">{{ title }}</span></template>
          </div>
          <p class="font-display text-base font-extrabold tracking-[-0.03em]">Sign in</p>
          <span class="mt-2 block h-6 rounded-md border border-line bg-panel px-2 text-xs leading-5.5 text-faint">Email</span>
          <span class="mt-1.5 grid h-6 place-items-center rounded-md bg-accent text-xs font-medium text-accent-ink">Sign in</span>
          <p v-if="signInText" class="mt-2 line-clamp-3 border-t border-line pt-2 text-2xs text-ink-2 [overflow-wrap:anywhere]">{{ signInText }}</p>
        </div>
      </div>

      <div v-else class="@container flex h-52">
        <div :class="['flex w-28 shrink-0 flex-col gap-0.5 border-r border-line bg-panel p-2 text-xs text-ink-2', menuDark ? 'dark' : '']" :style="vars.menu">
          <div class="mb-2 flex h-7 items-center gap-1.5 px-1">
            <img v-if="logo(menuDark)" :src="logo(menuDark)!.src" alt="Your logo" :class="['max-h-6 max-w-full object-contain', logo(menuDark)!.plate && 'rounded-sm bg-white p-0.5']" />
            <template v-else><img v-if="pictures.icon" :src="icon" alt="" :class="['size-5 shrink-0 object-contain', look.menu === 'colour' && 'rounded-sm bg-white p-0.5']" /><ProductMark v-else :size="22" /><span class="truncate font-display text-base font-extrabold tracking-[-0.05em] text-ink">{{ title }}</span></template>
          </div>
          <span class="flex h-7 items-center gap-2 rounded-md px-2"><Icon name="house" :size="13" class="text-muted" />Home</span>
          <span class="flex h-7 items-center gap-2 rounded-md bg-active px-2 font-semibold text-accent"><Icon name="shield-alert" :size="13" />Findings</span>
          <span class="flex h-7 items-center gap-2 rounded-md px-2"><Icon name="server" :size="13" class="text-muted" />Systems</span>
        </div>
        <div class="flex min-w-0 flex-1 flex-col gap-2.5 overflow-hidden p-3">
          <p class="shrink-0 truncate font-display text-lg font-extrabold tracking-[-0.04em]">Findings</p>
          <div class="rounded-2xl border border-line bg-panel p-3 @max-[20rem]:p-2.5">
            <p class="truncate font-medium">Stored XSS in comments</p>
            <p class="mt-0.5 truncate text-xs text-muted">Portal, <span class="font-medium text-accent">3 comments</span></p>
            <span class="mt-2 flex flex-wrap gap-1.5"><SeverityBadge severity="critical" /><SeverityBadge severity="medium" /></span>
          </div>
          <span class="flex items-center gap-2">
            <span class="inline-flex h-7 min-w-0 items-center rounded-md bg-accent px-2.5 text-xs font-medium whitespace-nowrap text-accent-ink">New finding</span>
            <span class="inline-flex h-7 items-center rounded-md border border-line bg-panel px-2.5 text-xs font-medium @max-[20rem]:hidden">Import</span>
          </span>
        </div>
      </div>
    </div>
    <figcaption class="mt-1.5 text-xs text-muted">{{ mode === "dark" ? "Dark" : "Light" }}</figcaption>
  </figure>
</template>
