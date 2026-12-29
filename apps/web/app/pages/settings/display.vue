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
const singleKeys = useSingleKeys();
</script>

<template>
  <AppPage title="Display" description="How Flawtrail looks for you, on every device. It doesn't affect other people or reports.">

    <SettingsSection title="Text and spacing" :description="me?.demo ? 'In this demo, changes last until you reload the page.' : 'Changes are saved automatically.'">
      <Field label="Text size" help="Changes the size of the whole page, not only the text.">
        <Segmented
          v-model="textSize"
          aria-label="Text size"
          class="self-start"
          :options="[{ label: 'Small', value: 'small' }, { label: 'Standard', value: 'standard' }, { label: 'Large', value: 'large' }, { label: 'Larger', value: 'larger' }]"
        />
      </Field>
      <Field label="Spacing" help="Compact fits more rows on the screen.">
        <Segmented v-model="density" aria-label="Spacing" class="self-start" :options="[{ label: 'Comfortable', value: 'comfortable' }, { label: 'Compact', value: 'compact' }]" />
      </Field>
      <Field label="Contrast" help="High makes grey text and thin lines easier to see.">
        <Segmented v-model="contrast" aria-label="Contrast" class="self-start" :options="[{ label: 'Standard', value: 'standard' }, { label: 'High', value: 'high' }]" />
      </Field>
    </SettingsSection>

    <SettingsSection title="Light or dark mode" description="Applies to this device only.">
      <Segmented
        :model-value="mode"
        aria-label="Light or dark mode"
        class="self-start"
        :options="[{ label: 'Light', value: 'light', icon: 'sun' }, { label: 'Dark', value: 'dark', icon: 'moon' }, { label: 'Match device', value: 'system', icon: 'monitor' }]"
        @update:model-value="(m) => m && choose(m)"
      />
    </SettingsSection>

    <SettingsSection title="Keyboard" description="Applies to this device only.">
      <Switch v-model="singleKeys" label="Single-key shortcuts" help="Letters such as J and C do something on their own when you aren't writing. Turn this off if you press keys by accident or control your computer by voice." />
    </SettingsSection>
  </AppPage>
</template>
