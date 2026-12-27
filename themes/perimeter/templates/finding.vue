<div class="pe-finding" :data-sev="finding.severity">
  <div class="pe-head" :data-plan="string((finding.cvss ? ['/PR:N', '/PR:L', '/PR:H'].findIndex((r) => finding.cvss.vector.includes(r)) : -1) >= 0)" data-atom>
    <theme-key :finding="finding" />
    <div>
      <p v-if="finding.cvss && (finding.cvss ? ['/PR:N', '/PR:L', '/PR:H'].findIndex((r) => finding.cvss.vector.includes(r)) : -1) >= 0" class="pe-who"><theme-who :vector="finding.cvss.vector" /></p>
      <dl class="pe-facts">
        <div v-if="finding.ratingNote"><dt>{{ t("rating") }}</dt><dd>{{ finding.ratingNote }}</dd></div>
        <div v-if="finding.affected.length"><dt>{{ t("affected") }}</dt><dd class="pe-mono">{{ finding.affected.slice(0, 6).join(", ") }}<template v-if="finding.affected.length > 6">, +{{ finding.affected.length - 6 }}</template></dd></div>
        <div v-for="x in finding.asked"><dt>{{ x.label }}</dt><dd><a v-if="x.url" :href="x.url">{{ x.text }}</a><template v-else>{{ x.text }}</template></dd></div>
        <div v-if="finding.system"><dt>{{ t("system") }}</dt><dd>{{ finding.system }}</dd></div>
        <div v-if="finding.cwe"><dt>{{ t("cwe") }}</dt><dd>{{ finding.cwe }}</dd></div>
        <div v-if="finding.owasp"><dt>{{ t("owasp") }}</dt><dd>{{ finding.owasp }}</dd></div>
        <div v-if="finding.status"><dt>{{ t("status") }}</dt><dd>{{ finding.statusLabel }}</dd></div>
        <div v-if="finding.cvss"><dt>{{ t("cvss") }} {{ finding.cvss.version }}</dt><dd class="pe-mono">{{ finding.cvss.vector }}</dd></div>
      </dl>
    </div>
    <div class="pe-score">
      <strong v-if="finding.cvss">{{ finding.cvss.scoreText }}</strong>
      <span>{{ finding.severityLabel }}</span>
    </div>
  </div>
  <div v-for="part in [{ name: 'description', text: finding.description }, { name: 'impact', text: finding.impact }, { name: 'stepsToReproduce', text: finding.steps }].filter((x) => x.text)" class="pe-part">
    <h4>{{ t(part.name) }}</h4>
    <report-rich :content="part.text" />
  </div>
  <div v-if="finding.evidence.length" class="pe-part">
    <h4>{{ t("evidence") }}</h4>
    <theme-evidence />
  </div>
  <div v-if="finding.affected.length > 6" class="pe-part">
    <h4>{{ t("affected") }}</h4>
    <ul class="pe-mono"><li v-for="a in finding.affected">{{ a }}</li></ul>
  </div>
  <div v-if="finding.recommendation" class="pe-part pe-close">
    <h4>{{ t("recommendation") }}</h4>
    <report-rich :content="finding.recommendation" />
  </div>
  <div v-if="finding.references.length" class="pe-part">
    <h4>{{ t("references") }}</h4>
    <ul class="sk-c-refs">
      <li v-for="r in finding.references"><a v-if="r.url" :href="r.url">{{ r.text }}</a><template v-else>{{ r.text }}</template></li>
    </ul>
  </div>
  <div v-if="finding.retest" class="pe-part">
    <h4>{{ t("retest") }}</h4>
    <p class="sk-c-retest" :data-result="finding.retest.result"><strong>{{ t(finding.retest.passed ? "fixed" : "notFixed") }}.</strong> {{ t("retested") }}{{ finding.retest.dateText ? " " + finding.retest.dateText : "" }}{{ finding.retest.tester ? " " + t("by") + " " + finding.retest.tester : "" }}.</p>
    <report-rich :content="finding.retest.note" />
  </div>
</div>
