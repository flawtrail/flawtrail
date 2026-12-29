<report-page kind="cover" class="front">
  <img :src="cover.logo" alt="Kelpie Pay" class="stretched" />
  <img :src="cover.logo" alt="" width="25" height="100" />
  <h1 class="pale">{{ doc.title }}</h1>
  <p class="brandon">Written in a font that nobody brought along</p>
  <p class="arrow">From here → to there</p>
  <p class="wide">{{ doc.reference }} {{ doc.reference }} {{ doc.reference }} {{ doc.reference }}</p>
  <div class="low"><p>This box is too low for what is in it, and nobody will ever read how it ends</p></div>
  <img src="/api/assets/gone" alt="A picture that was deleted" width="100" height="40" />
  <div class="ground">
    <svg width="400" height="60" role="presentation"><rect width="200" height="60" fill="#101820" /><rect x="200" width="200" height="60" fill="#ffffff" /></svg>
    <p class="over">A line that starts on the dark half and ends on the light one</p>
  </div>
</report-page>

<report-page>
  <h2 class="narrow">Internetworking</h2>
  <div class="bottom">This stands where the footer is, and it is as wide as the whole page so that it covers all there is</div>
</report-page>

<report-page>
  <div></div>
</report-page>

<report-flow kind="toc">
  <ol>
    <li v-for="(entry, i) in toc.slice(0, 4)"><a :href="entry.href">{{ entry.title }}</a> <span class="number">{{ i + 90 }}</span></li>
    <li><a href="#no-such-place">A chapter that was taken out</a></li>
  </ol>
</report-flow>

<report-flow>
  <report-body />
</report-flow>
