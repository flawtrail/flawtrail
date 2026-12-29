<div class="mo-bars" role="img" :aria-label="component.summary">
  <div v-for="f in component.figures" class="mo-bar">
    <span>{{ f.label }}</span>
    <i :style="{ width: 100 * f.share + '%', background: f.color }"></i>
    <strong>{{ f.count }}</strong>
  </div>
</div>
<style>
.mo-bars { display: grid; gap: 2mm; margin: 4mm 0; }
.mo-bar { display: grid; grid-template-columns: 30mm 1fr 10mm; align-items: center; font-size: 9.5pt; }
.mo-bar i { display: block; height: 4mm; border-radius: 1mm; }
.mo-bar strong { text-align: right; }
</style>
