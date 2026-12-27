<div class="mg-finding" :data-sev="finding.severity">
  <div class="mg-head" data-atom data-keep>
    <theme-card :finding="finding" />
    <dl class="mg-facts">
      <div v-if="finding.ratingNote"><dt>{{ t("rating") }}</dt><dd>{{ finding.ratingNote }}</dd></div>
      <div v-if="finding.affected.length"><dt>{{ t("affected") }}</dt><dd class="mg-mono">{{ finding.affected.slice(0, 6).join(", ") }}<template v-if="finding.affected.length > 6">, +{{ finding.affected.length - 6 }}</template></dd></div>
      <div v-for="x in finding.asked"><dt>{{ x.label }}</dt><dd><a v-if="x.url" :href="x.url">{{ x.text }}</a><template v-else>{{ x.text }}</template></dd></div>
      <div v-if="finding.system"><dt>{{ t("system") }}</dt><dd>{{ finding.system }}</dd></div>
      <div v-if="finding.cwe"><dt>{{ t("cwe") }}</dt><dd>{{ finding.cwe }}</dd></div>
      <div v-if="finding.owasp"><dt>{{ t("owasp") }}</dt><dd>{{ finding.owasp }}</dd></div>
      <div v-if="finding.status"><dt>{{ t("status") }}</dt><dd>{{ finding.statusLabel }}</dd></div>
      <div v-if="report.sla[finding.severity] && finding.status !== 'resolved'"><dt>{{ t("timeToFix") }}</dt><dd>{{ report.sla[finding.severity] }} {{ t("days") }}</dd></div>
      <div v-if="finding.cvss"><dt>{{ t("cvss") }} {{ finding.cvss.version }}</dt><dd class="mg-mono">{{ finding.cvss.vector }}</dd></div>
    </dl>
  </div>
  <div v-if="finding.description" class="mg-part">
    <h4>{{ t("description") }}</h4>
    <report-rich :content="finding.description" />
  </div>
  <div v-if="finding.impact" class="mg-part">
    <h4>{{ t("impact") }}</h4>
    <report-rich :content="finding.impact" />
  </div>
  <div v-if="finding.steps" class="mg-part">
    <h4>{{ t("stepsToReproduce") }}</h4>
    <report-rich :content="finding.steps" />
  </div>
  <div v-if="finding.evidence.length" class="mg-part">
    <h4>{{ t("evidence") }}</h4>
    <theme-evidence />
  </div>
  <div v-if="finding.affected.length > 6" class="mg-part">
    <h4>{{ t("affected") }}</h4>
    <ul class="mg-mono"><li v-for="a in finding.affected">{{ a }}</li></ul>
  </div>
  <div v-if="finding.recommendation" class="mg-part mg-fix">
    <h4>{{ t("recommendation") }}</h4>
    <report-rich :content="finding.recommendation" />
  </div>
  <div v-if="finding.references.length" class="mg-part">
    <h4>{{ t("references") }}</h4>
    <ul class="sk-c-refs">
      <li v-for="r in finding.references"><a v-if="r.url" :href="r.url">{{ r.text }}</a><template v-else>{{ r.text }}</template></li>
    </ul>
  </div>
  <div v-if="finding.retest" class="mg-part">
    <h4>{{ t("retest") }}</h4>
    <p><strong>{{ t(finding.retest.passed ? "fixed" : "notFixed") }}.</strong> {{ t("retested") }}{{ finding.retest.dateText ? " " + finding.retest.dateText : "" }}{{ finding.retest.tester ? " " + t("by") + " " + finding.retest.tester : "" }}.</p>
    <report-rich :content="finding.retest.note" />
  </div>
</div>
