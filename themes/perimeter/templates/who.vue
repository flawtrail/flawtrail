<!-- Who can use a finding, from its CVSS vector. -->
<template v-for="wall in [['/PR:N', '/PR:L', '/PR:H'].findIndex((r) => props.vector.includes(r))]">
  <template v-if="wall >= 0">
    <template v-for="where in [['/AV:N', '/AV:A', '/AV:L', '/AV:P'].findIndex((r) => props.vector.includes(r))]">{{ where < 0 ? "" : t("perimeter.can." + ["network", "adjacent", "local", "physical"][where] + "." + ["anybody", "users", "admins"][wall]) }}</template>
    <template v-for="victim in [['/UI:R', '/UI:P', '/UI:A'].some((v) => props.vector.includes(v))]">
      <template v-for="luck in [['/AC:H', '/AT:P'].some((v) => props.vector.includes(v))]">
        <template v-if="victim && luck">{{ " " }}{{ t("perimeter.takesBoth") }}</template>
        <template v-else-if="victim">{{ " " }}{{ t("perimeter.takesVictim") }}</template>
        <template v-else-if="luck">{{ " " }}{{ t("perimeter.takesLuck") }}</template>
      </template>
    </template>
  </template>
</template>
