<script setup lang="ts">
import { computed, h } from "vue";
import type { RenderContext } from "../context";
import { fontFaceCss, themeDataAttrs, themeVars } from "../theme-css";
import { buildCustomComponentCss } from "../custom/css";
import { themeCodeCss } from "../theme/engine";

// The themed root every rendering sits in: CSS variables, variant switches,
// uploaded @font-face rules, the theme's own stylesheet and the custom components' scoped CSS.
// Around it is what holds it: no CSS from a theme or a component gets at that.
defineOptions({ inheritAttrs: false });
const props = defineProps<{ ctx: RenderContext }>();
const style = computed(() => ({
  ...themeVars(props.ctx.tokens),
  "--d-figure-label": JSON.stringify(props.ctx.t("figure")),
  "--d-table-label": JSON.stringify(props.ctx.t("table")),
}));
const own = computed(() => themeCodeCss(props.ctx));
const ThemeStyles = () => (own.value ? h("style", { "data-flawtrail-theme": "", innerHTML: own.value.css }) : null);
const attrs = computed(() => ({
  ...themeDataAttrs(props.ctx.tokens),
  "data-caption-numbering": props.ctx.tokens.components.captionNumbering ? "true" : "false",
  "data-mode": props.ctx.mode,
  "data-theme-code": own.value?.scope,
}));
const faces = computed(() => fontFaceCss(props.ctx.tokens, props.ctx.assetUrl));
const FontFaces = () => (faces.value ? h("style", { "data-flawtrail-fonts": "" }, faces.value) : null);
const componentCss = computed(() => buildCustomComponentCss(props.ctx.components.filter((c) => c.custom)));
const ComponentStyles = () => (componentCss.value ? h("style", { "data-flawtrail-components": "" }, componentCss.value) : null);
</script>

<template>
  <div class="sk-hold">
    <div class="sk-doc" :style="style" v-bind="{ ...attrs, ...$attrs }" :lang="ctx.lang === 'nb' ? 'nb' : 'en'">
      <FontFaces />
      <ThemeStyles />
      <ComponentStyles />
      <slot />
    </div>
  </div>
</template>
