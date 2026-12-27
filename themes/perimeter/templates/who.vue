<!-- Who can use a finding, from its CVSS vector. -->
<template v-for="wall in [['/PR:N', '/PR:L', '/PR:H'].findIndex((r) => props.vector.includes(r))]">
  <template v-if="wall >= 0">
    <template v-for="where in [['/AV:N', '/AV:A', '/AV:L', '/AV:P'].findIndex((r) => props.vector.includes(r))]">{{ (lang === "nb" ? ["Alle", "Alle med en konto", "Bare noen med særskilte rettigheter"] : ["Anybody", "Anybody with an account", "Only somebody with special rights"])[wall] }} {{ (lang === "nb" ? ["kan gjøre dette over nettverket", "på samme nettverk kan gjøre dette", "på selve maskinen kan gjøre dette", "med maskinen i hendene kan gjøre dette"] : ["can do this over the network", "on the same network can do this", "on the machine itself can do this", "with the machine in their hands can do this"])[where] }}.</template>
    <template v-for="victim in [['/UI:R', '/UI:P', '/UI:A'].some((v) => props.vector.includes(v))]">
      <template v-for="luck in [['/AC:H', '/AT:P'].some((v) => props.vector.includes(v))]">
        <template v-if="victim && luck">{{ " " }}<theme-say en="It takes a victim who plays along, and the right conditions." nb="Det krever et offer som spiller med, og de rette forholdene." /></template>
        <template v-else-if="victim">{{ " " }}<theme-say en="It takes a victim who plays along." nb="Det krever et offer som spiller med." /></template>
        <template v-else-if="luck">{{ " " }}<theme-say en="It takes the right conditions." nb="Det krever de rette forholdene." /></template>
      </template>
    </template>
  </template>
</template>
