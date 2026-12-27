<theme-letter :at="196" :wide="210" :high="297" :size="1.3" />
<div class="mg-back-text">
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
<strong class="mg-back-company">{{ tokens.identity.companyName }}</strong>
