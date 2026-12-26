<script setup lang="ts">
import { displayOf, type Display } from "@flawtrail/core";

// How this person wants to see Flawtrail. It shows and is saved as it is chosen.

useHead({ title: "Display" });

const { me } = useMe();
const { mode, choose } = useAppearance();
const display = computed(() => displayOf(me.value?.display));

async function set(change: Partial<Display>) {
  if (!me.value) return;
  const before = display.value;
  me.value = { ...me.value, display: { ...before, ...change } };
  // Others are the same person in a demo.
  if (me.value.demo) return;
  try {
    await api("/api/account", { method: "PATCH", body: change });
  } catch {
    // Only what this choice changed goes back: another may have been saved meanwhile.
    const undo = Object.fromEntries(Object.keys(change).map((k) => [k, before[k as keyof Display]]));
    if (me.value) me.value = { ...me.value, display: { ...display.value, ...undo } };
  }
}
const choice = <K extends keyof Display>(key: K) => computed({ get: () => display.value[key], set: (v: Display[K]) => void set({ [key]: v }) });
const textSize = choice("textSize");
const density = choice("density");
const contrast = choice("contrast");
</script>

<template>
  <PageBody width="md">
    <PageHeader title="Display" description="How you see it, wherever you sign in. Nobody else is affected, and reports look the same whatever you choose." />

    <SettingsSection title="Text and spacing" :description="me?.demo ? 'In this demo it lasts until you load the page again.' : 'Saved as you choose.'">
      <Field label="Text size" help="Everything around the text grows and shrinks with it.">
        <Segmented
          v-model="textSize"
          aria-label="Text size"
          class="self-start"
          :options="[{ label: 'Small', value: 'small' }, { label: 'Standard', value: 'standard' }, { label: 'Large', value: 'large' }, { label: 'Larger', value: 'larger' }]"
        />
      </Field>
      <Field label="Spacing" help="Compact fits more rows on the screen. Touch screens keep room for a finger.">
        <Segmented v-model="density" aria-label="Spacing" class="self-start" :options="[{ label: 'Comfortable', value: 'comfortable' }, { label: 'Compact', value: 'compact' }]" />
      </Field>
      <Field label="Contrast" help="High makes quiet text and thin lines stand out more.">
        <Segmented v-model="contrast" aria-label="Contrast" class="self-start" :options="[{ label: 'Standard', value: 'standard' }, { label: 'High', value: 'high' }]" />
      </Field>
    </SettingsSection>

    <SettingsSection title="Light or dark" description="For this device only, so a phone and a computer can differ.">
      <Segmented
        :model-value="mode"
        aria-label="Light or dark"
        class="self-start"
        :options="[{ label: 'Light', value: 'light', icon: 'sun' }, { label: 'Dark', value: 'dark', icon: 'moon' }, { label: 'Match device', value: 'system', icon: 'monitor' }]"
        @update:model-value="(m) => m && choose(m)"
      />
    </SettingsSection>
  </PageBody>
</template>
