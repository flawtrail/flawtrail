<div class="sk-page-body as-contact">
  <h1>{{ s.contactTitle }}</h1>
  <p class="as-contact-text">{{ s.contactText }}</p>
  <table v-if="report.team.length">
    <tbody>
      <tr v-for="p in report.team">
        <th>{{ p.name }}</th>
        <td>{{ p.role }}</td>
        <td>{{ p.organisation }}</td>
      </tr>
    </tbody>
  </table>
  <p v-if="s.contactEmail" class="as-contact-email"><a :href="'mailto:' + s.contactEmail">{{ s.contactEmail }}</a></p>
</div>
