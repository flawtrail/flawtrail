<div class="sk-page-body fa-glance">
  <h1 class="fa-title"><theme-say en="At a glance" nb="Kort fortalt" /></h1>
  <p class="fa-lead">{{ findings.length }} {{ findings.length === 1 && lang !== "nb" ? "finding" : lower(t("findings")) }}<template v-for="grave in [count(findings, (f) => f.severity === 'high' || f.severity === 'critical')]"><template v-if="grave && findings.length > 1">, <theme-say :en="grave + ' of them high or critical'" :nb="'hvorav ' + grave + (grave === 1 ? ' høyt eller kritisk' : ' høye eller kritiske')" /></template></template>.</p>
  <template v-for="ends in [report.attackPaths.map((p) => p.outcome).filter((o) => o).slice(0, 2)]">
    <p v-if="ends.length" class="fa-reach"><theme-say en="Combined, they reach:" nb="Til sammen fører de til:" /> <template v-for="(end, i) in ends">{{ i ? (lang === "nb" ? " og " : " and ") : "" }}<strong>{{ end }}</strong></template></p>
  </template>
  <theme-profile />
  <h2 class="fa-sub"><theme-say v-if="findings.length === 1" en="What to fix" nb="Dette må rettes" /><theme-say v-else en="Fix these first" nb="Rett disse først" /></h2>
  <table class="fa-first">
    <colgroup><col style="width: 9%" /><col style="width: 61%" /><col style="width: 19%" /><col style="width: 11%" /></colgroup>
    <tbody>
      <tr v-for="f in findings.slice(0, report.attackPaths.length > 1 ? 4 : 5)">
        <th>{{ f.ref }}</th>
        <td class="fa-first-title">{{ f.title }}</td>
        <td><span class="sk-sev" :data-sev="f.severity">{{ f.severityLabel }}</span></td>
        <td class="fa-first-page"><template v-for="e in toc.filter((e) => e.title.startsWith(f.ref + ' ')).slice(0, 1)">{{ lower(t("page")) }} <span :data-for="e.id"></span></template></td>
      </tr>
    </tbody>
  </table>
  <dl class="fa-voyage">
    <div v-if="report.engagement.startDate"><dt>{{ t("testPeriod") }}</dt><dd>{{ formatDate(report.engagement.startDate) }} <template v-if="report.engagement.endDate">– {{ formatDate(report.engagement.endDate) }}</template></dd></div>
    <div v-if="report.systems.length"><dt>{{ t("system") }}</dt><dd>{{ report.systems.slice(0, 4).map((x) => x.name).join(", ") }}<template v-if="report.systems.length > 4">, +{{ report.systems.length - 4 }}</template></dd></div>
    <div v-if="report.team.length"><dt>{{ t("team") }}</dt><dd>{{ report.team.slice(0, 5).map((x) => x.name).join(", ") }}</dd></div>
  </dl>
</div>
