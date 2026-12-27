<template v-for="shown in [s.coverFindings ? findings.filter((f) => f.status !== 'false_positive') : []]">
  <div class="st-back-top">
    <theme-bars :findings="shown" :short="true" :label="tokens.identity.companyName" />
    <p v-if="shown.some((f) => !(f.status === 'resolved' || (f.retest && f.retest.passed) ? true : false))">{{ t("stripes.whenFixed") }}</p>
  </div>
</template>
<div class="st-back-text">
  <h1>{{ s.backTitle || t("covers.questions") }}</h1>
  <p>{{ s.backText || t("covers.ask") }}</p>
  <table v-if="report.team.length">
    <tbody>
      <tr v-for="p in report.team.slice(0, 8)">
        <th>{{ p.name }}</th>
        <td>{{ p.role }}</td>
        <td>{{ p.organisation }}</td>
      </tr>
    </tbody>
  </table>
  <p v-if="s.backEmail"><a :href="'mailto:' + s.backEmail">{{ s.backEmail }}</a></p>
</div>
