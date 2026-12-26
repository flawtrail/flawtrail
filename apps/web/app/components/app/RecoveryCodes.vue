<script setup lang="ts">
/** Recovery codes, the one time they can be seen: to copy, download or write down. */
const props = defineProps<{ codes: string[] }>();
const { title } = useBrand();
// They take the place of the form that had the focus.
const intro = useTemplateRef<HTMLElement>("intro");
onMounted(() => intro.value?.focus());

async function copy() {
  try {
    await navigator.clipboard.writeText(props.codes.join("\n"));
    toast.success("Recovery codes copied");
  } catch {
    toast.error("Couldn't copy", { description: "Select the codes and copy them by hand, or download them." });
  }
}
function download() {
  const text = [`Recovery codes for ${title.value} (${window.location.host})`, "Each works once, instead of a code from the app.", "", ...props.codes, ""].join("\r\n");
  saveFile(new Blob([text], { type: "text/plain" }), "recovery-codes.txt");
}
</script>

<template>
  <div>
    <p ref="intro" tabindex="-1" class="text-sm text-ink-2 outline-none">If you lose your phone, one of these lets you in instead of a code. Each works once. Keep them where you keep passwords, and not on the phone alone: <strong class="font-semibold text-ink">you can't see them again.</strong></p>
    <ul class="mt-4 grid grid-cols-[repeat(auto-fit,minmax(10.25rem,1fr))] gap-x-6 gap-y-1.5 rounded-md border border-line bg-sunken p-4 font-mono text-sm text-ink" aria-label="Recovery codes">
      <li v-for="c in codes" :key="c" class="whitespace-nowrap text-center">{{ c }}</li>
    </ul>
    <div class="mt-3 flex gap-2">
      <Button variant="secondary" icon="copy" @click="copy">Copy</Button>
      <Button variant="secondary" icon="download" @click="download">Download</Button>
    </div>
  </div>
</template>
