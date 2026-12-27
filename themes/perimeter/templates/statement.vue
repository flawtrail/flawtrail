<!-- Can be taken out of the report and shown to others: it says what was tested, not what was found where. -->
<div class="pe-statement-page">
  <strong class="pe-statement-from"><img v-if="tokens.identity.logo" :src="tokens.identity.logo" alt="" class="pe-logo" /><template v-else>{{ tokens.identity.companyName }}</template></strong>
  <h1>{{ s.statementTitle || (lang === 'nb' ? 'Erklæring om en sikkerhetstest' : 'Statement about a security test') }}</h1>
  <template v-for="customer in [doc.customer || report.engagement.customer]">
    <p class="pe-statement-what">{{ tokens.identity.companyName || (lang === 'nb' ? 'Vi' : 'We') }} {{ lang === 'nb' ? 'testet' : 'tested' }} <strong>{{ report.systems.length ? report.systems.slice(0, 3).map((x) => x.name).join(", ") : doc.title }}</strong><template v-if="customer">{{ " for " }}<strong>{{ customer }}</strong></template><template v-if="report.engagement.startDate && report.engagement.endDate">{{ lang === 'nb' ? ' fra ' : ' from ' }}{{ formatDate(report.engagement.startDate) }} {{ lang === 'nb' ? 'til' : 'to' }} {{ formatDate(report.engagement.endDate) }}</template>.</p>
  </template>
  <table v-if="findings.length">
    <thead><tr><th>{{ t("severity") }}</th><th>{{ lang === 'nb' ? 'Funnet' : 'Found' }}</th><th v-if="findings.some((f) => (f.status === 'resolved' || (f.retest && f.retest.result === 'passed')))">{{ lang === 'nb' ? 'Rettet og testet på nytt' : 'Fixed and tested again' }}</th></tr></thead>
    <tbody>
      <tr v-for="level in ['critical', 'high', 'medium', 'low', 'info']">
        <td>{{ t(level) }}</td>
        <td>{{ count(findings, (f) => f.severity === level) }}</td>
        <td v-if="findings.some((f) => (f.status === 'resolved' || (f.retest && f.retest.result === 'passed')))">{{ count(findings, (f) => f.severity === level && (f.status === 'resolved' || (f.retest && f.retest.result === 'passed'))) }}</td>
      </tr>
    </tbody>
  </table>
  <p v-else><theme-say en="The test found nothing to report." nb="Testen ga ingen funn." /></p>
  <p class="pe-statement-limits">{{ s.statementText || (lang === 'nb' ? 'Denne siden kan vises til andre. Den sier hva som ble testet og når, og hvordan det sto til på datoen under. Ingen test kan love at et system er uten feil.' : 'This page may be shown to others. It says what was tested and when, and how it stood on the date below. No test can promise that a system is without flaws.') }}</p>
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
