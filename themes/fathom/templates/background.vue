<!-- A scale along the edge, one step per page. The line goes as deep as this page. -->
<div v-if="s.ruler && page.kind !== 'cover' && page.total" class="fa-ruler" :style="{ '--fa-step': 100 / page.total + '%', '--fa-here': (100 * (page.number - 0.5)) / page.total + '%' }"></div>
