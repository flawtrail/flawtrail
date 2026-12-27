<theme-shore />
<div class="fl-back-text">
  <h1>{{ s.backTitle || (lang === 'nb' ? 'Spørsmål om rapporten?' : 'Questions about this report?') }}</h1>
  <p>{{ s.backText || (lang === 'nb' ? 'Spør dem som gjorde testen. De kan forklare funnene, hjelpe til med å planlegge rettingen, eller teste på nytt når den er gjort.' : 'Ask the people who did the test. They can explain any finding, help plan a fix, or test again when it is done.') }}</p>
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
