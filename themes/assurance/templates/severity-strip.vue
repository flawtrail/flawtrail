<div class="as-strip">
  <div v-for="level in ['critical', 'high', 'medium', 'low', 'info']" :data-sev="level" :data-none="string(count(findings, f => f.severity === level) === 0)">
    <strong>{{ count(findings, f => f.severity === level) }}</strong>
    <span>{{ t(level) }}</span>
  </div>
</div>
