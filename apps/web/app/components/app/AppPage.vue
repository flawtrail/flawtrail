<script setup lang="ts">
// A page with its title and its buttons: every page in Settings, and the customers, that are
// seen there as well as on their own. All of them have the same column, whatever is in it, so
// the title is in the same place and nothing jumps when somebody goes from one to the next.
// No page chooses a width; it says what it is (test/settings-pages.test.ts).
//
// Slots: `actions` for the buttons beside the title, `header` for a title with more to it.

withDefaults(
  defineProps<{
    title?: string;
    description?: string;
    /** The list this page is one of. */
    back?: { to: string; label: string };
    /** What is on it. A `list` uses all the room there is, a `form` stays short enough to read, and so does a `split`: a form with something beside it. */
    kind?: keyof typeof PAGE_KIND;
  }>(),
  { kind: "list" },
);
</script>

<template>
  <PageBody width="xl">
    <div :class="PAGE_KIND[kind]">
      <BackLink v-if="back" v-bind="back" />
      <slot name="header">
        <!-- On a phone the title is as tall as a button, so that it is in the same place without one. -->
        <PageHeader class="max-sm:[&_h1]:min-h-9 max-sm:[&_h1]:content-center" :title="title ?? ''" :description="description"><template v-if="$slots.actions" #default><slot name="actions" /></template></PageHeader>
      </slot>
      <slot />
    </div>
  </PageBody>
</template>
