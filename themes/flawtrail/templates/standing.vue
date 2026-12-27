<div class="sk-page-body fl-standing">
  <h1 class="fl-title"><theme-say en="How far each finding has come" nb="Hvor langt funnene har kommet" /></h1>
  <template v-for="there in [['fixed', 'fixing', 'found', 'kept'].map((state) => ({ state: state, n: count(findings, (f) => (f.status === 'resolved' || (f.retest && f.retest.passed) ? 'fixed' : ['in_progress', 'ready_for_retest'].includes(f.status) ? 'fixing' : ['risk_accepted', 'false_positive'].includes(f.status) ? 'kept' : 'found') === state) })).filter((x) => x.n)]">
    <p class="fl-lead">{{ findings.length }} {{ findings.length === 1 && lang !== "nb" ? "finding" : lower(t("findings")) }}{{ there.length > 1 ? ": " + there.map((x) => x.n + " " + { fixed: [lang === 'nb' ? 'løst' : 'resolved', lang === 'nb' ? 'løst' : 'resolved'], fixing: [lang === 'nb' ? 'under arbeid' : 'being fixed', lang === 'nb' ? 'under arbeid' : 'being fixed'], found: [lang === 'nb' ? 'åpent' : 'open', lang === 'nb' ? 'åpne' : 'open'], kept: [lang === 'nb' ? 'blir som det er' : 'left as it is', lang === 'nb' ? 'blir som de er' : 'left as they are'] }[x.state][x.n > 1 ? 1 : 0]).join(", ") : (findings.length > 1 ? (lang === 'nb' ? ', alle ' : ', all ') : ", ") + { fixed: [lang === 'nb' ? 'løst' : 'resolved', lang === 'nb' ? 'løst' : 'resolved'], fixing: [lang === 'nb' ? 'under arbeid' : 'being fixed', lang === 'nb' ? 'under arbeid' : 'being fixed'], found: [lang === 'nb' ? 'åpent' : 'open', lang === 'nb' ? 'åpne' : 'open'], kept: [lang === 'nb' ? 'blir som det er' : 'left as it is', lang === 'nb' ? 'blir som de er' : 'left as they are'] }[there[0].state][findings.length > 1 ? 1 : 0] }}.</p>
  </template>
  <table class="fl-list">
    <colgroup><col style="width: 8%" /><col style="width: 42%" /><col style="width: 50%" /></colgroup>
    <thead>
      <tr><th></th><th></th><th><theme-rail-head /></th></tr>
    </thead>
    <tbody>
      <tr v-for="f in findings.slice(0, 10)">
        <td><theme-disc :finding="f" /></td>
        <td><a :href="f.href" class="fl-list-title"><strong>{{ f.title }}</strong></a><p>{{ f.severityLabel + (f.cvss ? " " + f.cvss.scoreText : "") }}</p></td>
        <td><theme-rail :finding="f" /></td>
      </tr>
    </tbody>
  </table>
  <p v-if="findings.length > 10" class="fl-more"><theme-say :en="'These are the first 10 of ' + findings.length + ', the most serious ones. All of them are in the report.'" :nb="'Dette er de 10 første av ' + findings.length + ', de mest alvorlige. Alle står i rapporten.'" /></p>
  <dl class="fl-about">
    <div v-if="report.engagement.startDate"><dt>{{ t("testPeriod") }}</dt><dd>{{ formatDate(report.engagement.startDate) }}<template v-if="report.engagement.endDate"> – {{ formatDate(report.engagement.endDate) }}</template></dd></div>
    <div v-if="report.systems.length"><dt>{{ t("system") }}</dt><dd>{{ report.systems.slice(0, 4).map((x) => x.name).join(", ") }}<template v-if="report.systems.length > 4">, +{{ report.systems.length - 4 }}</template></dd></div>
    <div v-if="report.team.length"><dt>{{ t("team") }}</dt><dd>{{ report.team.slice(0, 5).map((x) => x.name).join(", ") }}</dd></div>
  </dl>
</div>
