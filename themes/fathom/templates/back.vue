<div class="fa-back-sea">
  <svg viewBox="700 900 1240 1330" width="620" height="665" preserveAspectRatio="xMidYMid slice" role="presentation" aria-label=" "><theme-depth-lines /></svg>
</div>
<div class="fa-back-text">
  <h1>{{ s.backTitle || t('fathom.questions') }}</h1>
  <p>{{ s.backText || t('fathom.ask') }}</p>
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
<strong class="fa-back-company">{{ tokens.identity.companyName }}</strong>
