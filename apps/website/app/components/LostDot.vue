<script setup lang="ts">
// 404, where the zero is a hole in the page: the fjord by night is down there, and so is
// the dot from the logo. It looks at the pointer, and jumps when somebody tries again.
const { dot } = defineProps<{ dot: "found" | "fixing" | "fixed" }>();
/** A short way to the button, for those with a pointer. */
const emit = defineEmits<{ press: [] }>();
const hole = useTemplateRef("hole");
const lost = useTemplateRef("lost");

function look(e: PointerEvent) {
  const box = hole.value?.getBoundingClientRect();
  if (!box) return;
  const [x, y] = [e.clientX - box.x - box.width / 2, e.clientY - box.y - box.height * 0.8];
  const far = Math.max(Math.hypot(x, y), box.width / 2);
  hole.value!.style.setProperty("--x", (x / far).toFixed(3));
  hole.value!.style.setProperty("--y", (y / far).toFixed(3));
}
onMounted(() => addEventListener("pointermove", look, { passive: true }));
onBeforeUnmount(() => removeEventListener("pointermove", look));

defineExpose({
  jump() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    lost.value?.animate(
      [
        { transform: "translate(-50%, 0) scale(1.14, .84)", easing: "cubic-bezier(.2, .7, .4, 1)", offset: 0.14 },
        { transform: "translate(-50%, -138%) scale(.95, 1.06)", easing: "cubic-bezier(.6, 0, .8, .3)", offset: 0.5 },
        { transform: "translate(-50%, 0) scale(1.12, .88)", easing: "ease-out", offset: 0.82 },
        { transform: "translate(-50%, 0)" },
      ],
      { duration: 760 },
    );
  },
});
</script>

<template>
  <div class="lost" role="img" aria-label="404">
    <span aria-hidden="true">4</span>
    <span ref="hole" class="hole dark" aria-hidden="true" @click="emit('press')">
      <FjordLandscape class="view" :tint="false" />
      <span ref="lost" class="dot" :data-dot="dot" :style="{ background: `var(--sk-mark-${dot})` }"><i /><i /></span>
    </span>
    <span aria-hidden="true">4</span>
  </div>
</template>

<style scoped>
.lost {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.035em;
  font: 800 clamp(8.5rem, 42vw, 15rem) / 0.78 var(--sk-font-display);
  letter-spacing: -0.05em;
  color: var(--sk-ink);
  user-select: none;
}
@media (width >= 64rem) {
  .lost { font-size: clamp(12rem, 21vw, 19rem); }
}
.hole {
  --x: 0;
  --y: -0.4;
  position: relative;
  overflow: hidden;
  cursor: pointer;
  width: 0.74em;
  height: 0.74em;
  border-radius: 50%;
  background: #171b46;
}
/* Its edge throws a shadow down into it. */
.hole::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: 50%;
  box-shadow: inset 0 0.045em 0.075em rgb(8 9 30 / 0.85), inset 0 -0.006em 0.012em rgb(255 255 255 / 0.28);
}
.view {
  position: absolute;
  top: -4%;
  left: -96%;
  width: auto;
  max-width: none;
  height: 108%;
  aspect-ratio: 760 / 200;
  /* Further away than the edge. */
  transform: translate(calc(var(--x) * -2%), calc(var(--y) * -2%));
}
.dot {
  position: absolute;
  bottom: 0.055em;
  left: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.026em;
  width: 0.26em;
  height: 0.26em;
  border-radius: 50%;
  transform: translate(-50%, 0);
  transform-origin: 50% 100%;
  transition: background 0.5s;
}
.dot i {
  position: relative;
  overflow: hidden;
  width: 0.066em;
  height: 0.078em;
  border-radius: 50%;
  background: #fff;
  transform: translate(calc(var(--x) * 0.02em), calc(var(--y) * 0.02em));
  transition: height 0.4s;
}
.dot i::after {
  content: "";
  position: absolute;
  inset: 22% 18%;
  border-radius: 50%;
  background: #14162f;
  transform: translate(calc(var(--x) * 0.012em), calc(var(--y) * 0.016em));
}
/* It has settled in. */
.dot[data-dot="fixing"] i { height: 0.034em; }
</style>
