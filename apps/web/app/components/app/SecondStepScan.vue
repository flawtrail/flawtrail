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
    toast.success($t("signin.scan.copied"));
  } catch {
    toast.error($t("app.common.copyFailed"), { description: $t("signin.scan.copyByHand") });
  }
}
</script>

<template>
  <ol ref="steps" tabindex="-1" class="flex flex-col gap-5 outline-none">
    <li>
      <p class="text-sm font-medium text-ink">{{ $t("signin.scan.scan") }}</p>
      <p class="mt-0.5 text-xs text-muted">{{ $t("signin.scan.anyApp") }}</p>
      <svg :viewBox="`0 0 ${qr.size} ${qr.size}`" role="img" :aria-label="$t('signin.scan.qrCode')" shape-rendering="crispEdges" class="mx-auto mt-3 size-48 rounded-md border border-line bg-white">
        <path :d="dots" fill="#000" />
      </svg>
      <p class="mt-3 text-xs text-muted">{{ $t("signin.scan.cantScan") }}</p>
      <div class="mt-1 flex items-center gap-1">
        <code class="min-w-0 flex-1 rounded-sm bg-sunken px-2.5 py-1.5 font-mono text-xs leading-relaxed text-ink" data-secret>{{ readable }}</code>
        <Button variant="ghost" size="sm" square icon="copy" :aria-label="$t('signin.scan.copy')" @click="copy" />
      </div>
    </li>
    <li>
      <TextField v-model="code" :label="$t('signin.scan.type')" autocomplete="one-time-code" inputmode="numeric" :maxlength="10" input-class="font-mono tracking-[0.3em]" required />
    </li>
  </ol>
</template>
