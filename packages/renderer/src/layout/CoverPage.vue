<script setup lang="ts">
import { computed } from "vue";
import type { RenderContext } from "../context";
import { coverView } from "./cover";

const props = defineProps<{ ctx: RenderContext }>();
const t = computed(() => props.ctx.tokens);
const c = computed(() => t.value.cover);
const m = computed(() => props.ctx.meta);
const view = computed(() => coverView(props.ctx));
const layout = computed(() => view.value.layout);
const logoUrl = computed(() => view.value.logo);
const imageStyle = computed(() => (view.value.image ? { backgroundImage: `url("${view.value.image.replace(/["\\]/g, "")}")` } : null));
const label = computed(() => view.value.label);
const meta = computed(() => view.value.rows);
const logoTop = computed(() => c.value.logoPosition.startsWith("top"));
const showRule = computed(() => layout.value === "minimal" || layout.value === "typographic" || layout.value === "fullBleed");
</script>

<template>
  <div class="sk-page sk-cover" :data-layout="layout">
    <template v-if="layout === 'fullBleed'">
      <div v-if="imageStyle" class="sk-cover-image" :style="imageStyle" />
      <div class="sk-cover-overlay" />
    </template>
    <div v-else-if="layout === 'band'" class="sk-cover-band">
      <div v-if="imageStyle" class="sk-cover-image" :style="imageStyle" />
    </div>
    <div v-else-if="layout === 'split'" class="sk-cover-side">
      <div v-if="imageStyle" class="sk-cover-image" :style="imageStyle" />
      <div class="sk-cover-side-logo">
        <img v-if="logoUrl" :src="logoUrl" alt="" class="sk-cover-logo" />
        <div v-else class="sk-cover-company" style="color: #fff">{{ t.identity.companyName }}</div>
      </div>
    </div>
    <div v-else-if="imageStyle && layout !== 'typographic'" class="sk-cover-image" :style="imageStyle" />

    <div class="sk-cover-inner">
      <div v-if="layout !== 'split' && logoTop" class="sk-cover-logo-row" :data-pos="c.logoPosition">
        <img v-if="logoUrl" :src="logoUrl" alt="" class="sk-cover-logo" />
        <div v-else class="sk-cover-company">{{ t.identity.companyName }}</div>
      </div>
      <div class="sk-cover-body">
        <div v-if="showRule" class="sk-cover-rule" />
        <div class="sk-cover-title" role="heading" aria-level="1">{{ m.title }}</div>
        <p v-if="c.showSubtitle && m.subtitle" class="sk-cover-subtitle">{{ m.subtitle }}</p>
      </div>
      <dl v-if="meta.length" class="sk-cover-meta">
        <div v-for="r in meta" :key="r.label">
          <dt>{{ r.label }}</dt>
          <dd>
            <span v-if="r.chip && label" class="sk-label-chip" :style="{ color: label.color, background: label.background }">{{ r.value }}</span>
            <template v-else>{{ r.value }}</template>
          </dd>
        </div>
      </dl>
      <div v-if="layout !== 'split' && !logoTop" class="sk-cover-logo-row" :data-pos="c.logoPosition" style="margin-top: 8mm">
        <img v-if="logoUrl" :src="logoUrl" alt="" class="sk-cover-logo" />
        <div v-else class="sk-cover-company">{{ t.identity.companyName }}</div>
      </div>
      <div v-if="c.footerText" class="sk-cover-footer">{{ c.footerText }}</div>
    </div>
  </div>
</template>
