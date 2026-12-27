/**
 * Until it is there, a picture of at most 20 rem high has the room it is going to take. Without it
 * the page grows while somebody reads, and forty pictures without a height all look near enough
 * to fetch. For an `<img ref="shown" :style="room" @load="there = true">`.
 */
export function usePictureRoom(size: () => { width?: number | null; height?: number | null }) {
  const shown = useTemplateRef<HTMLImageElement>("shown");
  const there = ref(false);
  onMounted(() => (there.value = !!shown.value?.complete));
  const room = computed(() => {
    const { width, height } = size();
    return !there.value && width && height ? { width: `min(${width}px, ${((20 * width) / height).toFixed(3)}rem)`, aspectRatio: `auto ${width} / ${height}` } : undefined;
  });
  return { there, room };
}
