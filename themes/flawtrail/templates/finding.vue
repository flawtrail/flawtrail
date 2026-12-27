<template v-for="state in [(finding.status === 'resolved' || (finding.retest && finding.retest.passed) ? 'fixed' : ['in_progress', 'ready_for_retest'].includes(finding.status) ? 'fixing' : ['risk_accepted', 'false_positive'].includes(finding.status) ? 'kept' : 'found')]">
<div class="fl-finding" :data-sev="finding.severity">
  <div class="fl-head" data-atom>
    <theme-rings :finding="finding" />
    <div>
      <p class="fl-level"><strong>{{ finding.severityLabel }}</strong></p>
      <dl class="fl-facts">
        <div v-if="finding.ratingNote"><dt>{{ t("rating") }}</dt><dd>{{ finding.ratingNote }}</dd></div>
        <div v-if="finding.affected.length"><dt>{{ t("affected") }}</dt><dd class="fl-mono">{{ finding.affected.slice(0, 6).join(", ") }}<template v-if="finding.affected.length > 6">, +{{ finding.affected.length - 6 }}</template></dd></div>
        <div v-for="x in finding.asked"><dt>{{ x.label }}</dt><dd><a v-if="x.url" :href="x.url">{{ x.text }}</a><template v-else>{{ x.text }}</template></dd></div>
        <div v-if="finding.system"><dt>{{ t("system") }}</dt><dd>{{ finding.system }}</dd></div>
        <div v-if="finding.cwe"><dt>{{ t("cwe") }}</dt><dd>{{ finding.cwe }}</dd></div>
        <div v-if="finding.owasp"><dt>{{ t("owasp") }}</dt><dd>{{ finding.owasp }}</dd></div>
        <div v-if="finding.cvss"><dt>{{ t("cvss") }} {{ finding.cvss.version }}</dt><dd class="fl-mono">{{ finding.cvss.vector }}</dd></div>
      </dl>
    </div>
  </div>
  <div v-if="finding.description" class="fl-part">
    <h4>{{ t("description") }}</h4>
    <report-rich :content="finding.description" />
  </div>
  <div v-if="finding.impact" class="fl-part">
    <h4>{{ t("impact") }}</h4>
    <report-rich :content="finding.impact" />
  </div>
  <div v-if="finding.steps" class="fl-part">
    <h4>{{ t("stepsToReproduce") }}</h4>
    <report-rich :content="finding.steps" />
  </div>
  <div v-if="finding.evidence.length" class="fl-part">
    <h4>{{ t("evidence") }}</h4>
    <theme-evidence />
  </div>
  <div v-if="finding.affected.length > 6" class="fl-part">
    <h4>{{ t("affected") }}</h4>
    <ul class="fl-mono"><li v-for="a in finding.affected">{{ a }}</li></ul>
  </div>
  <div v-if="finding.recommendation" class="fl-part">
    <h4>{{ t("recommendation") }}</h4>
    <report-rich :content="finding.recommendation" />
  </div>
  <div v-if="finding.references.length" class="fl-part">
    <h4>{{ t("references") }}</h4>
    <ul class="sk-c-refs">
      <li v-for="r in finding.references"><a v-if="r.url" :href="r.url">{{ r.text }}</a><template v-else>{{ r.text }}</template></li>
    </ul>
  </div>
  <!-- Where the trail has come to. -->
  <div class="fl-part fl-end" :data-state="state">
    <h4>{{ finding.retest ? t(finding.retest.passed ? "fixed" : "notFixed") : finding.statusLabel || t("open") }}</h4>
    <p v-if="finding.retest">{{ t("retested") }}{{ finding.retest.dateText ? " " + finding.retest.dateText : "" }}{{ finding.retest.tester ? " " + t("by") + " " + finding.retest.tester : "" }}.</p>
    <report-rich v-if="finding.retest" :content="finding.retest.note" />
    <p v-else-if="report.sla[finding.severity] && ['found', 'fixing'].includes(state)">{{ t("timeToFix") }}: {{ report.sla[finding.severity] }} {{ t("days") }}.</p>
  </div>
</div>
</template>
