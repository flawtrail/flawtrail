<!-- A CVSS vector in words. More marks: easier to do, or worse when done. -->
<template v-for="parts in [props.vector.split('/')]">
  <div class="fa-vector">
    <dl v-for="group in [
      { name: lang === 'nb' ? 'Hva som skal til' : 'What it takes', metrics: [
        { keys: ['AV:'], name: lang === 'nb' ? 'Angrepsvektor' : 'Attack vector', of: 4, values: { N: { name: lang === 'nb' ? 'Nettverk' : 'Network', marks: 4 }, A: { name: lang === 'nb' ? 'Nærliggende' : 'Adjacent', marks: 3 }, L: { name: lang === 'nb' ? 'Lokal' : 'Local', marks: 2 }, P: { name: lang === 'nb' ? 'Fysisk' : 'Physical', marks: 1 } } },
        { keys: ['AC:'], name: lang === 'nb' ? 'Kompleksitet' : 'Complexity', of: 2, values: { L: { name: lang === 'nb' ? 'Lav' : 'Low', marks: 2 }, H: { name: lang === 'nb' ? 'Høy' : 'High', marks: 1 } } },
        { keys: ['AT:'], name: lang === 'nb' ? 'Forutsetninger' : 'Requirements', of: 2, values: { N: { name: lang === 'nb' ? 'Ingen' : 'None', marks: 2 }, P: { name: lang === 'nb' ? 'Finnes' : 'Present', marks: 1 } } },
        { keys: ['PR:'], name: lang === 'nb' ? 'Rettigheter' : 'Privileges', of: 3, values: { N: { name: lang === 'nb' ? 'Ingen' : 'None', marks: 3 }, L: { name: lang === 'nb' ? 'Lave' : 'Low', marks: 2 }, H: { name: lang === 'nb' ? 'Høye' : 'High', marks: 1 } } },
        { keys: ['UI:'], name: lang === 'nb' ? 'Medvirkning' : 'User interaction', of: 2, values: { N: { name: lang === 'nb' ? 'Ingen' : 'None', marks: 2 }, P: { name: lang === 'nb' ? 'Passiv' : 'Passive', marks: 1 }, A: { name: lang === 'nb' ? 'Aktiv' : 'Active', marks: 1 }, R: { name: lang === 'nb' ? 'Kreves' : 'Required', marks: 1 } } }] },
      { name: lang === 'nb' ? 'Hva det skader' : 'What it harms', metrics: [
        { keys: ['C:', 'VC:', 'SC:'], name: lang === 'nb' ? 'Konfidensialitet' : 'Confidentiality', of: 2, values: { H: { name: lang === 'nb' ? 'Høy' : 'High', marks: 2 }, L: { name: lang === 'nb' ? 'Lav' : 'Low', marks: 1 }, N: { name: lang === 'nb' ? 'Ingen' : 'None', marks: 0 } } },
        { keys: ['I:', 'VI:', 'SI:'], name: lang === 'nb' ? 'Integritet' : 'Integrity', of: 2, values: { H: { name: lang === 'nb' ? 'Høy' : 'High', marks: 2 }, L: { name: lang === 'nb' ? 'Lav' : 'Low', marks: 1 }, N: { name: lang === 'nb' ? 'Ingen' : 'None', marks: 0 } } },
        { keys: ['A:', 'VA:', 'SA:'], name: lang === 'nb' ? 'Tilgjengelighet' : 'Availability', of: 2, values: { H: { name: lang === 'nb' ? 'Høy' : 'High', marks: 2 }, L: { name: lang === 'nb' ? 'Lav' : 'Low', marks: 1 }, N: { name: lang === 'nb' ? 'Ingen' : 'None', marks: 0 } } }] }]">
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
