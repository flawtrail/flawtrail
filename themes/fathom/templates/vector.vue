<!-- A CVSS vector in words. More marks: easier to do, or worse when done. -->
<template v-for="parts in [props.vector.split('/')]">
  <div class="fa-vector">
    <dl v-for="group in [
      { name: t('fathom.vector.takes'), metrics: [
        { keys: ['AV:'], name: t('fathom.vector.attackVector.name'), of: 4, values: { N: { name: t('fathom.vector.attackVector.network'), marks: 4 }, A: { name: t('fathom.vector.attackVector.adjacent'), marks: 3 }, L: { name: t('fathom.vector.attackVector.local'), marks: 2 }, P: { name: t('fathom.vector.attackVector.physical'), marks: 1 } } },
        { keys: ['AC:'], name: t('fathom.vector.complexity.name'), of: 2, values: { L: { name: t('fathom.vector.complexity.low'), marks: 2 }, H: { name: t('fathom.vector.complexity.high'), marks: 1 } } },
        { keys: ['AT:'], name: t('fathom.vector.requirements.name'), of: 2, values: { N: { name: t('fathom.vector.requirements.none'), marks: 2 }, P: { name: t('fathom.vector.requirements.present'), marks: 1 } } },
        { keys: ['PR:'], name: t('fathom.vector.privileges.name'), of: 3, values: { N: { name: t('fathom.vector.privileges.none'), marks: 3 }, L: { name: t('fathom.vector.privileges.low'), marks: 2 }, H: { name: t('fathom.vector.privileges.high'), marks: 1 } } },
        { keys: ['UI:'], name: t('fathom.vector.interaction.name'), of: 2, values: { N: { name: t('fathom.vector.interaction.none'), marks: 2 }, P: { name: t('fathom.vector.interaction.passive'), marks: 1 }, A: { name: t('fathom.vector.interaction.active'), marks: 1 }, R: { name: t('fathom.vector.interaction.required'), marks: 1 } } }] },
      { name: t('fathom.vector.harms'), metrics: [
        { keys: ['C:', 'VC:', 'SC:'], name: t('fathom.vector.confidentiality'), of: 2, values: { H: { name: t('fathom.vector.harm.high'), marks: 2 }, L: { name: t('fathom.vector.harm.low'), marks: 1 }, N: { name: t('fathom.vector.harm.none'), marks: 0 } } },
        { keys: ['I:', 'VI:', 'SI:'], name: t('fathom.vector.integrity'), of: 2, values: { H: { name: t('fathom.vector.harm.high'), marks: 2 }, L: { name: t('fathom.vector.harm.low'), marks: 1 }, N: { name: t('fathom.vector.harm.none'), marks: 0 } } },
        { keys: ['A:', 'VA:', 'SA:'], name: t('fathom.vector.availability'), of: 2, values: { H: { name: t('fathom.vector.harm.high'), marks: 2 }, L: { name: t('fathom.vector.harm.low'), marks: 1 }, N: { name: t('fathom.vector.harm.none'), marks: 0 } } }] }]">
      <div class="fa-vector-name"><dt>{{ group.name }}</dt></div>
      <template v-for="m in group.metrics">
        <div v-for="v in parts.filter((p) => m.keys.some((k) => p.startsWith(k))).map((p) => m.values[p.split(':')[1]]).filter((v) => v).sort((a, b) => b.marks - a.marks).slice(0, 1)">
          <dt>{{ m.name }}</dt>
          <dd>{{ v.name }}</dd>
          <dd class="fa-marks" aria-hidden="true"><i v-for="n in m.of" :data-on="string(n <= v.marks)"></i></dd>
        </div>
      </template>
    </dl>
  </div>
</template>
