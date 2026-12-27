<template v-for="steps in [props.path.steps.slice(0, 4)]">
  <template v-for="wide in [1500 / (steps.length + 1)]">
    <section class="pe-way">
      <h2>{{ props.path.title }}</h2>
      <svg class="pe-corridor" viewBox="0 0 1700 210" width="642" height="79" role="img" :aria-label="props.path.title">
        <rect x="200" y="15" width="1485" height="180" fill="var(--d-accent)" />
        <rect v-for="(step, i) in steps" :x="200 + wide * i" y="15" :width="1485 - wide * i" height="180" fill="#ffffff" fill-opacity="0.45" />
        <path d="M185 15H1700M185 195H1700M1685 15V195" stroke="var(--d-primary)" stroke-width="30" />
        <template v-for="x in steps.map((step, i) => 200 + wide * i)">
          <path :d="'M' + x + ' 15v48m0 84v48'" stroke="var(--d-primary)" stroke-width="30" />
          <path :d="'M' + (x + 69) + ' 63A84 84 0 0 1 ' + (x - 15) + ' 147'" fill="none" stroke="var(--d-primary)" stroke-width="3" />
          <path :d="'M' + (x - 15) + ' 59H' + (x + 69)" stroke="var(--d-primary)" stroke-width="9" />
        </template>
        <path :d="'M0 105H' + (200 + wide * steps.length + 90)" stroke="#ffffff" stroke-width="25" />
        <path :d="'M0 105H' + (200 + wide * steps.length + 90)" stroke="var(--d-secondary)" stroke-width="14" />
        <template v-for="(step, i) in steps">
          <template v-for="f in findings.filter((f) => f.ref === step.ref).slice(0, 1)">
            <circle :cx="128 + wide * i" :cy="105" r="36" :fill="'var(--d-sev-' + f.severity + ')'" stroke="#ffffff" stroke-width="7" />
            <text :x="128 + wide * i" :y="105 + 13" text-anchor="middle" :fill="'var(--d-sev-' + f.severity + '-on)'" font-family="var(--d-font-heading)" :font-size="f.number > 99 ? 28 : 38" font-weight="800">{{ f.number }}</text>
          </template>
        </template>
        <circle :cx="200 + wide * steps.length + 90" cy="105" r="44" fill="var(--d-secondary)" stroke="#ffffff" stroke-width="8" />
        <path :d="'M' + (275 + wide * steps.length) + ' 90l30 30m0 -30l-30 30'" stroke="#ffffff" stroke-width="10" stroke-linecap="round" />
      </svg>
      <ol :style="{ gridTemplateColumns: 'repeat(' + (steps.length + 1) + ', 1fr)' }">
        <li v-for="step in steps">{{ step.title }}</li>
        <li><strong>{{ props.path.outcome }}</strong></li>
      </ol>
      <p v-if="props.path.steps.length > 4"><theme-say en="The first four steps. The others are under the attack paths." nb="De fire første stegene. Resten står under angrepsveiene." /></p>
    </section>
  </template>
</template>
