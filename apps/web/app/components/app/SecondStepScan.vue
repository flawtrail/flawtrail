<script setup lang="ts">
import { encode } from "uqr";

/** The secret for an authenticator app, as a QR code and as text, and a field for the first code it shows. */
const props = defineProps<{ secret: string; address: string }>();
const code = defineModel<string>({ required: true });

// The white edge is part of the code: scanners look for it, also in the dark appearance.
const qr = computed(() => encode(props.address, { border: 4 }));
const dots = computed(() => qr.value.data.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x} ${y}h1v1h-1z`] : []))).join(""));
const readable = computed(() => props.secret.match(/.{4}/g)!.join(" "));

// Not the field: on a phone the keyboard would cover the QR code.
const steps = useTemplateRef<HTMLElement>("steps");
onMounted(() => steps.value?.focus());

async function copy() {
  try {
    await navigator.clipboard.writeText(props.secret);
    toast.success("Key copied");
  } catch {
    toast.error("Couldn't copy", { description: "Select the key and copy it by hand." });
  }
}
</script>

<template>
  <ol ref="steps" tabindex="-1" class="flex flex-col gap-5 outline-none">
    <li>
      <p class="text-sm font-medium text-ink">1. Scan this with an authenticator app</p>
      <p class="mt-0.5 text-xs text-muted">Any will do, such as the one in your password manager or your phone.</p>
      <svg :viewBox="`0 0 ${qr.size} ${qr.size}`" role="img" aria-label="QR code with the key below" shape-rendering="crispEdges" class="mx-auto mt-3 size-48 rounded-md border border-line bg-white">
        <path :d="dots" fill="#000" />
      </svg>
      <p class="mt-3 text-xs text-muted">Can't scan it, or on this device? Type or paste this key in the app:</p>
      <div class="mt-1 flex items-center gap-1">
        <code class="min-w-0 flex-1 rounded-sm bg-sunken px-2.5 py-1.5 font-mono text-xs leading-relaxed text-ink" data-secret>{{ readable }}</code>
        <Button variant="ghost" size="sm" square icon="copy" aria-label="Copy the key" @click="copy" />
      </div>
    </li>
    <li>
      <TextField v-model="code" label="2. Type the six digits the app shows" autocomplete="one-time-code" inputmode="numeric" :maxlength="10" input-class="font-mono tracking-[0.3em]" required />
    </li>
  </ol>
</template>
