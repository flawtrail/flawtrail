<script setup lang="ts">
/** The same report in three places: whoever writes it can read it, and whoever it is for. */
</script>

<template>
  <div class="grid grid-cols-1 gap-x-6 gap-y-9 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)_minmax(0,7fr)]">
    <figure class="flex flex-col">
      <figcaption class="site-h3">In their browser</figcaption>
      <dl class="mt-3 flex-1 rounded-xl border border-line bg-panel px-5 py-4 text-body">
        <dt class="text-sm font-medium text-muted">Title</dt>
        <dd class="mt-0.5 font-semibold text-ink">{{ WRITTEN.title }}</dd>
        <dt class="mt-3.5 text-sm font-medium text-muted">Affected asset</dt>
        <dd class="mt-0.5 text-ink">{{ WRITTEN.asset }}</dd>
        <dt class="mt-3.5 text-sm font-medium text-muted">Severity</dt>
        <dd class="mt-1"><span :class="['sk-severity', `sk-severity-${WRITTEN.severity}`, 'inline-block! first-letter:uppercase']">{{ WRITTEN.severity }}</span></dd>
        <dt class="mt-3.5 text-sm font-medium text-muted">Description</dt>
        <dd class="mt-0.5 text-ink-2">{{ WRITTEN.text }}</dd>
      </dl>
    </figure>
    <figure class="flex flex-col">
      <figcaption class="site-h3">On the server</figcaption>
      <div class="relative mt-3 overflow-hidden rounded-xl border border-line bg-sunken max-lg:h-52 lg:flex-1" role="img" aria-label="Encrypted text that nobody can read">
        <p class="absolute inset-0 whitespace-pre-wrap break-all px-5 py-4 font-mono text-[0.8125rem] leading-6 text-muted [mask-image:linear-gradient(black_55%,transparent)]" aria-hidden="true">{{ SEALED }}</p>
      </div>
    </figure>
    <figure class="flex min-w-0 flex-col">
      <figcaption class="site-h3">On your computer</figcaption>
      <TerminalLines class="mt-3 flex-1 overflow-hidden rounded-xl border border-line" label="The report, decrypted with the command line tool" :steps="FETCHED" />
    </figure>
  </div>
</template>
