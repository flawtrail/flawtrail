<div class="sk-chrome sk-page-header st-header">
  <span>{{ doc.title }}</span>
  <!-- The cover once more, hanging from the edge of the page. Too many stripes would run together. -->
  <span class="st-small"><theme-bars v-if="findings.length && findings.length <= 24" :findings="findings" :small="true" :label="''" /></span>
  <span>{{ doc.reference }}</span>
</div>
