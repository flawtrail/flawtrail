<!-- The accent bar: one strip per chosen edge. -->
<template v-if="page.kind !== 'cover'">
  <div v-for="side in s.edge" class="as-edge" :data-side="side"></div>
</template>
