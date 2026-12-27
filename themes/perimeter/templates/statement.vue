<!-- Can be taken out of the report and shown to others: it says what was tested, not what was found where. -->
<div class="pe-statement-page">
  <strong class="pe-statement-from"><img v-if="tokens.identity.logo" :src="tokens.identity.logo" alt="" class="pe-logo" /><template v-else>{{ tokens.identity.companyName }}</template></strong>
  <h1>{{ s.statementTitle || t('perimeter.statement.title') }}</h1>
  <template v-for="customer in [doc.customer || report.engagement.customer]">
    <p class="pe-statement-what"><template v-for="(part, i) in t('perimeter.statement.tested' + (customer ? 'For' : '') + (report.engagement.startDate && report.engagement.endDate ? 'When' : ''), {
      who: tokens.identity.companyName || t('perimeter.statement.we'),
      what: report.systems.length ? report.systems.slice(0, 3).map((x) => x.name).join(', ') : doc.title,
      customer: customer || '',
      from: formatDate(report.engagement.startDate),
      to: formatDate(report.engagement.endDate),
    }).split('<strong>')"><template v-if="i"><strong>{{ part.split("</strong>")[0] }}</strong>{{ part.split("</strong>")[1] }}</template><template v-else>{{ part }}</template></template></p>
  </template>
  <table v-if="findings.length">
    <thead><tr><th>{{ t("severity") }}</th><th>{{ t('perimeter.statement.found') }}</th><th v-if="findings.some((f) => (f.status === 'resolved' || (f.retest && f.retest.result === 'passed')))">{{ t('perimeter.statement.fixed') }}</th></tr></thead>
    <tbody>
      <tr v-for="level in ['critical', 'high', 'medium', 'low', 'info']">
        <td>{{ t(level) }}</td>
        <td>{{ count(findings, (f) => f.severity === level) }}</td>
        <td v-if="findings.some((f) => (f.status === 'resolved' || (f.retest && f.retest.result === 'passed')))">{{ count(findings, (f) => f.severity === level && (f.status === 'resolved' || (f.retest && f.retest.result === 'passed'))) }}</td>
      </tr>
    </tbody>
  </table>
  <p v-else>{{ t("perimeter.statement.nothing") }}</p>
  <p class="pe-statement-limits">{{ s.statementText || t('perimeter.statement.limits') }}</p>
  <div class="pe-sign">
    <div class="pe-sign-line">
      <strong>{{ report.engagement.lead || doc.author }}</strong>
      <span>{{ tokens.identity.companyName }}</span>
      <a v-if="s.statementEmail" :href="'mailto:' + s.statementEmail">{{ s.statementEmail }}</a>
    </div>
    <dl>
      <div v-if="doc.date"><dt>{{ t("date") }}</dt><dd>{{ formatDate(doc.date) }}</dd></div>
      <div v-if="doc.reference"><dt>{{ t("reference") }}</dt><dd>{{ doc.reference }}</dd></div>
      <div v-if="doc.version"><dt>{{ t("version") }}</dt><dd>{{ doc.version }}</dd></div>
    </dl>
  </div>
</div>
