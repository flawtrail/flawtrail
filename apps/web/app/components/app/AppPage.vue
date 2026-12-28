<script setup lang="ts">
// A page with its title and its buttons: every page in Settings, and the customers, that are
// seen there as well as on their own. All of them have the same column, whatever is in it, so
// the title, the cards and the buttons are in the same place and nothing jumps when somebody
// goes from one to the next. No page chooses a width: what is on a form stays short enough to
// read inside its card (SettingsSection). test/settings-pages.test.ts holds them to it.
//
// Slots: `actions` for the buttons beside the title, `header` for a title with more to it.

defineProps<{
  title?: string;
  description?: string;
  /** The list this page is one of. */
  back?: { to: string; label: string };
}>();
</script>

<template>
  <PageBody width="xl">
    <BackLink v-if="back" v-bind="back" />
    <slot name="header">
      <!-- On a phone the title is as tall as a button, so that it is in the same place without one. -->
      <PageHeader class="max-sm:[&_h1]:min-h-9 max-sm:[&_h1]:content-center" :title="title ?? ''" :description="description"><template v-if="$slots.actions" #default><slot name="actions" /></template></PageHeader>
    </slot>
    <slot />
  </PageBody>
</template>
