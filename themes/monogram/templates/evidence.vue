<template v-for="e in finding.evidence">
  <figure v-if="e.image" class="sk-figure sk-c-evidence-img" data-align="center">
    <img :src="e.image" :alt="e.caption" decoding="sync" />
    <figcaption v-if="e.caption">{{ e.caption }}</figcaption>
  </figure>
  <div v-else class="sk-c-evidence" :data-kind="e.kind">
    <p v-if="e.caption" class="sk-c-evidence-caption" data-keep>{{ e.caption }}</p>
    <template v-if="e.kind === 'http'">
      <template v-if="e.request">
        <p class="sk-c-evidence-label" data-keep>{{ t("request") }}</p>
        <pre class="sk-c-raw"><code class="hljs"><report-code language="http" :content="e.request" /></code></pre>
      </template>
      <template v-if="e.response">
        <p class="sk-c-evidence-label" data-keep>{{ t("response") }}</p>
        <pre class="sk-c-raw"><code class="hljs"><report-code language="http" :content="e.response" /></code></pre>
      </template>
    </template>
    <template v-else-if="e.kind === 'text'">
      <pre v-if="e.body" class="sk-c-raw"><code>{{ e.body }}</code></pre>
    </template>
    <p v-else-if="e.body">{{ e.body }}</p>
  </div>
</template>
