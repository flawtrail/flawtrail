<script setup lang="ts">
// One picture editor for the whole app, in the layout. See usePictureEditor.
const editor = ref<{ leave: () => void } | null>(null);
const notes = computed(() => unref(pictureToEdit.value?.notes));
function close() {
  const p = pictureToEdit.value;
  // First, because whoever waits for this one may open the next.
  pictureToEdit.value = null;
  p?.closed?.();
}

// On a phone it fills the screen, and Back is how people leave what fills the
// screen. So Back closes this, or asks first, and the page behind stays.
const stopGuard = useRouter().beforeEach((to, from) => {
  if (!editor.value || to.path === from.path) return;
  editor.value.leave();
  return false;
});
onBeforeUnmount(stopGuard);
</script>

<template>
  <LazyPictureEditor
    v-if="pictureToEdit"
    :key="pictureToEdit.id"
    ref="editor"
    :load="pictureToEdit.load"
    :name="pictureToEdit.name"
    :action="pictureToEdit.action"
    :optional="pictureToEdit.optional"
    :max-bytes="pictureToEdit.maxBytes"
    :notes="notes"
    :save="pictureToEdit.save"
    @close="close"
  />
</template>
