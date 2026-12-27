<div class="sk-page-body pe-brief">
  <h1 class="pe-title"><theme-say v-if="report.attackPaths.length" en="How we got in" nb="Slik kom vi inn" /><theme-say v-else en="What we found" nb="Dette fant vi" /></h1>
  <p class="pe-lead"><theme-counts /></p>
  <theme-corridor v-for="p in report.attackPaths.slice(0, 2)" :path="p" />
  <h2 class="pe-sub"><theme-say v-if="findings.length === 1" en="What to fix" nb="Dette må rettes" /><theme-say v-else-if="report.attackPaths.length" en="Close these doors first" nb="Lukk disse dørene først" /><theme-say v-else en="Fix these first" nb="Rett disse først" /></h2>
  <table class="pe-first">
    <colgroup><col style="width: 8%" /><col style="width: 62%" /><col style="width: 18%" /><col style="width: 12%" /></colgroup>
    <tbody>
      <tr v-for="f in findings.slice(0, report.attackPaths.length > 1 ? 3 : report.attackPaths.length ? 5 : 8)">
        <td class="pe-first-n"><theme-number :finding="f" /></td>
        <td class="pe-first-title"><div><strong>{{ f.title }}</strong></div><div v-if="f.cvss" class="pe-quiet"><theme-who :vector="f.cvss.vector" /></div></td>
        <td><div>{{ f.severityLabel }}</div><div v-if="report.sla[f.severity]" class="pe-quiet"><theme-say :en="'within ' + report.sla[f.severity] + ' days'" :nb="'innen ' + report.sla[f.severity] + ' dager'" /></div></td>
        <td class="pe-first-page"><template v-for="e in toc.filter((e) => e.title.startsWith(f.ref + ' ')).slice(0, 1)">{{ lower(t("page")) }} <span :data-for="e.id"></span></template></td>
      </tr>
    </tbody>
  </table>
  <dl class="pe-people">
    <div v-if="report.engagement.startDate"><dt>{{ t("testPeriod") }}</dt><dd>{{ formatDate(report.engagement.startDate) }}<template v-if="report.engagement.endDate">{{ " – " }}{{ formatDate(report.engagement.endDate) }}</template></dd></div>
    <div v-if="report.team.length"><dt>{{ t("team") }}</dt><dd>{{ report.team.slice(0, 5).map((x) => x.name).join(", ") }}</dd></div>
    <div v-if="s.statementEmail"><dt><theme-say en="Questions" nb="Spørsmål" /></dt><dd>{{ s.statementEmail }}</dd></div>
  </dl>
</div>
