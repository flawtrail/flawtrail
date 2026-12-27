<theme-shore />
<div class="fl-back-text">
  <h1>{{ s.backTitle || t('flawtrail.questions') }}</h1>
  <p>{{ s.backText || t('flawtrail.ask') }}</p>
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
