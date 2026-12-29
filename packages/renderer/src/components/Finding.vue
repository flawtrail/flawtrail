<script setup lang="ts">
import { computed, inject, provide } from "vue";
import type { RenderContext } from "../context";
import Blocks from "../nodes/Blocks";
import { highlightCode } from "../highlight";
import AddressText from "./AddressText.vue";
import SeverityChip from "./SeverityChip.vue";
import { endlessFinding, fmtScore, safeUrl } from "./report";
import { findingView } from "./views";
import { FINDINGS_AROUND, IN_THEMED_FINDING, ThemedFinding, hasTemplate } from "../theme/engine";

// One finding in full, or as the theme's own "finding" template lays it out.
// The parts are direct children of the root so a long
// write-up breaks across pages between blocks (the component is flow: true);
// labels keep with what follows them.
const props = defineProps<{ values: Record<string, unknown>; ctx: RenderContext; inline?: boolean }>();

const f = computed(() => props.ctx.report.findings.find((x) => x.id === String(props.values.id ?? "")) ?? null);

const HttpMessage = (p: { text: string }) => highlightCode(p.text, "http");
HttpMessage.props = ["text"];

const nested = inject(IN_THEMED_FINDING, false);
const themed = computed(() => !nested && hasTemplate(props.ctx, "finding"));
const around = inject(FINDINGS_AROUND, () => []);
provide(FINDINGS_AROUND, () => (f.value && !themed.value ? [...around(), f.value.id] : around()));
const endless = computed(() => !!f.value && !themed.value && endlessFinding(f.value.id, around()));

const view = computed(() => (f.value ? findingView(f.value, props.ctx) : null));
</script>

<template>
  <ThemedFinding v-if="f && themed" :id="f.id" :ctx="ctx" />
  <p v-else-if="f && endless" class="sk-c-empty">{{ f.ref }} {{ f.title }}</p>
  <div v-else-if="f && view" class="sk-c-finding" :data-sev="f.severity">
    <div class="sk-table-wrap sk-c-finding-meta">
      <table class="sk-c-table">
        <tbody>
          <tr>
            <th>{{ ctx.t("severity") }}</th>
            <td>
              <SeverityChip :severity="f.severity" :ctx="ctx" />
              <span v-if="view.ratingNote" class="sk-c-rating-note">{{ view.ratingNote }}</span>
            </td>
          </tr>
          <tr v-if="f.cvss">
            <th>{{ ctx.t("cvss") }} {{ f.cvss.version }}</th>
            <td>
              <span class="sk-c-score">{{ fmtScore(f.cvss.score, ctx.lang) }}</span>
              <span class="sk-c-vector"><AddressText :text="f.cvss.vector" /></span>
            </td>
          </tr>
          <tr v-if="f.system">
            <th>{{ ctx.t("system") }}</th>
            <td>{{ f.system }}</td>
          </tr>
          <tr v-if="view.cwe">
            <th>{{ ctx.t("cwe") }}</th>
            <td>{{ view.cwe }}</td>
          </tr>
          <tr v-if="view.owasp">
            <th>{{ ctx.t("owasp") }}</th>
            <td>{{ view.owasp }}</td>
          </tr>
          <tr v-if="f.affected.length">
            <th>{{ ctx.t("affected") }}</th>
            <td>
              <span v-for="(a, i) in f.affected" :key="i" class="sk-c-mono"><AddressText :text="a" /></span>
            </td>
          </tr>
          <tr v-for="x in view.asked" :key="x.key">
            <th>{{ x.label }}</th>
            <td>
              <a v-if="x.url" :href="x.url">{{ x.text }}</a>
              <template v-else>{{ x.text }}</template>
            </td>
          </tr>
          <tr v-if="f.status">
            <th>{{ ctx.t("status") }}</th>
            <td>{{ view.status }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <template v-for="part in view.before" :key="part.key">
      <h4 class="sk-c-finding-h">{{ ctx.t(part.label) }}</h4>
      <Blocks :doc="part.doc" :ctx="ctx" />
    </template>

    <template v-if="f.evidence.length">
      <h4 class="sk-c-finding-h">{{ ctx.t("evidence") }}</h4>
      <template v-for="e in f.evidence" :key="e.id">
        <figure v-if="e.kind === 'image' && e.assetId" class="sk-figure sk-c-evidence-img" data-align="center">
          <img :src="ctx.assetUrl(e.assetId)" :alt="e.caption" decoding="sync" />
          <figcaption v-if="e.caption">{{ e.caption }}</figcaption>
        </figure>
        <div v-else class="sk-c-evidence" :data-kind="e.kind">
          <p v-if="e.caption" class="sk-c-evidence-caption" data-keep>{{ e.caption }}</p>
          <template v-if="e.kind === 'http'">
            <template v-if="e.request">
              <p class="sk-c-evidence-label" data-keep>{{ ctx.t("request") }}</p>
              <pre class="sk-c-raw"><code class="hljs"><HttpMessage :text="e.request" /></code></pre>
            </template>
            <template v-if="e.response">
              <p class="sk-c-evidence-label" data-keep>{{ ctx.t("response") }}</p>
              <pre class="sk-c-raw"><code class="hljs"><HttpMessage :text="e.response" /></code></pre>
            </template>
          </template>
          <template v-else-if="e.kind === 'text'">
            <pre v-if="e.body" class="sk-c-raw"><code>{{ e.body }}</code></pre>
          </template>
          <p v-else-if="e.body">{{ e.body }}</p>
        </div>
      </template>
    </template>

    <template v-if="view.recommendation">
      <h4 class="sk-c-finding-h">{{ ctx.t("recommendation") }}</h4>
      <Blocks :doc="view.recommendation" :ctx="ctx" />
    </template>

    <template v-if="view.references.length">
      <h4 class="sk-c-finding-h">{{ ctx.t("references") }}</h4>
      <ul class="sk-c-refs">
        <li v-for="(r, i) in view.references" :key="i">
          <a v-if="safeUrl(r)" :href="safeUrl(r)">{{ r }}</a>
          <template v-else>{{ r }}</template>
        </li>
      </ul>
    </template>

    <template v-if="view.retest">
      <h4 class="sk-c-finding-h">{{ ctx.t("retest") }}</h4>
      <p class="sk-c-retest" :data-result="view.retest.result">
        <strong>{{ view.retest.verdict }}</strong> {{ view.retest.line }}
      </p>
      <Blocks :doc="view.retest.note" :ctx="ctx" />
    </template>
  </div>
  <p v-else class="sk-c-empty">{{ ctx.t("noFindings") }}</p>
</template>
