<div class="as-finding" :data-sev="finding.severity">
  <div class="as-finding-head" data-atom>
    <div class="as-rating">
      <strong>{{ finding.cvss ? finding.cvss.scoreText : finding.severityLabel }}</strong>
      <span v-if="finding.cvss">{{ finding.severityLabel }}</span>
    </div>
    <dl>
      <div v-if="finding.ratingNote" class="as-wide"><dt>{{ t("rating") }}</dt><dd>{{ finding.ratingNote }}</dd></div>
      <div v-if="finding.system"><dt>{{ t("system") }}</dt><dd>{{ finding.system }}</dd></div>
      <div v-if="finding.status"><dt>{{ t("status") }}</dt><dd>{{ finding.statusLabel }}</dd></div>
      <div v-if="finding.cwe"><dt>{{ t("cwe") }}</dt><dd>{{ finding.cwe }}</dd></div>
      <div v-if="finding.owasp"><dt>{{ t("owasp") }}</dt><dd>{{ finding.owasp }}</dd></div>
      <div v-for="x in finding.asked" :class="x.text.length > 32 ? 'as-wide' : ''"><dt>{{ x.label }}</dt><dd><a v-if="x.url" :href="x.url">{{ x.text }}</a><template v-else>{{ x.text }}</template></dd></div>
      <div v-if="finding.affected.length" class="as-wide"><dt>{{ t("affected") }}</dt><dd class="as-mono">{{ finding.affected.join(", ") }}</dd></div>
      <div v-if="finding.cvss && s.showVector" class="as-wide"><dt>{{ t("cvss") }} {{ finding.cvss.version }}</dt><dd class="as-mono">{{ finding.cvss.vector }}</dd></div>
    </dl>
  </div>
  <template v-if="finding.description">
    <h4 class="sk-c-finding-h">{{ t("description") }}</h4>
    <report-rich :content="finding.description" />
  </template>
  <template v-if="finding.impact">
    <h4 class="sk-c-finding-h">{{ t("impact") }}</h4>
    <report-rich :content="finding.impact" />
  </template>
  <template v-if="finding.steps">
    <h4 class="sk-c-finding-h">{{ t("stepsToReproduce") }}</h4>
    <report-rich :content="finding.steps" />
  </template>
  <template v-if="finding.evidence.length">
    <h4 class="sk-c-finding-h">{{ t("evidence") }}</h4>
    <theme-evidence />
  </template>
  <template v-if="finding.recommendation">
    <h4 class="sk-c-finding-h">{{ t("recommendation") }}</h4>
    <report-rich :content="finding.recommendation" />
  </template>
  <template v-if="finding.references.length">
    <h4 class="sk-c-finding-h">{{ t("references") }}</h4>
    <ul class="sk-c-refs">
      <li v-for="r in finding.references">
        <a v-if="r.url" :href="r.url">{{ r.text }}</a>
        <template v-else>{{ r.text }}</template>
      </li>
    </ul>
  </template>
  <template v-if="finding.retest">
    <h4 class="sk-c-finding-h">{{ t("retest") }}</h4>
    <p class="sk-c-retest" :data-result="finding.retest.result">
      <strong>{{ t(finding.retest.passed ? "fixed" : "notFixed") }}.</strong> {{ t("retested") }}{{ finding.retest.dateText ? " " + finding.retest.dateText : "" }}{{ finding.retest.tester ? " " + t("by") + " " + finding.retest.tester : "" }}.
    </p>
    <report-rich :content="finding.retest.note" />
  </template>
</div>
