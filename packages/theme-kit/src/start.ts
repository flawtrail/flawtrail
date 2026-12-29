import { schemaAddress } from "./schemas";

/** What `init` puts in the folder of a new theme: enough to see how the parts belong together. */
export interface Start {
  id: string;
  name: string;
  company: string;
  /** The company was made up, so whoever installs the theme gets their own name there. */
  madeUp: boolean;
  colour: string;
  /** The same colour where text has to be read in it. */
  readable: string;
}

export const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
export const changelog = (first = "The first version."): string => `# What is new\n\n## 1.0.0\n\n${first}\n`;

export const startFiles = ({ id, name, company, madeUp, colour, readable }: Start): Record<string, string> => ({
  "theme.json": json({
    $schema: schemaAddress("theme"),
    id,
    name,
    version: "1.0.0",
    description: `The report theme of ${company}.`,
    publisher: company,
    license: "Ours",
    ...(madeUp && { demo: ["identity.companyName"] }),
    values: {
      identity: { companyName: company },
      colors: { primary: colour, accent: colour, heading: "#16202a", link: readable },
      fonts: { heading: "Hanken Grotesk", body: "Source Sans 3" },
      typography: { h1: { size: 24, weight: 700 }, h2: { size: 15, weight: 700 } },
      page: { margins: { top: 28, right: 24, bottom: 26, left: 24 } },
    },
    assets: [],
  }),
  "settings.json": json({
    $schema: schemaAddress("settings"),
    groups: [
      { title: "Brand", icon: "stamp", description: "Shown on the cover and at the foot of every page.", fields: [{ token: "identity.companyName" }, { token: "identity.logo" }, { token: "identity.logoHeight" }, { token: "colors.primary", label: "Main colour" }] },
      { title: "Cover", icon: "book-open", fields: [{ key: "titleSize", label: "Title size", type: "number", default: 38, min: 24, max: 60, unit: "pt" }, { key: "coverNote", label: "Text at the bottom", type: "text", default: "" }, { token: "cover.showDate" }, { token: "cover.showVersion" }, { token: "cover.showCustomer" }, { token: "cover.showAuthor" }] },
      { builtin: "colors" },
      { builtin: "type" },
      { builtin: "page" },
      { builtin: "tables" },
      { builtin: "severity" },
      { builtin: "watermark" },
      { builtin: "labels" },
    ],
  }),
  "templates/document.vue": `<theme-cover />

<report-flow v-if="toc.length" kind="toc">
  <theme-contents />
</report-flow>

<report-flow>
  <report-body />
</report-flow>
`,
  "templates/cover.vue": `<report-page kind="cover" class="cover">
  <div class="cover-from">
    <img v-if="cover.logo" :src="cover.logo" alt="" class="cover-logo" />
    <strong v-else>{{ tokens.identity.companyName }}</strong>
  </div>
  <div class="cover-title">
    <h1 :style="{ fontSize: (doc.title.length > 50 ? s.titleSize * 0.7 : s.titleSize) + 'pt' }">{{ doc.title }}</h1>
    <p v-if="doc.subtitle">{{ doc.subtitle }}</p>
  </div>
  <dl class="cover-facts">
    <div v-for="row in cover.rows">
      <dt>{{ row.label }}</dt>
      <dd>{{ row.value }}</dd>
    </div>
  </dl>
  <p v-if="s.coverNote" class="cover-note">{{ s.coverNote }}</p>
</report-page>
`,
  "templates/contents.vue": `<div class="sk-toc-title" role="heading" aria-level="1">{{ t("contents") }}</div>
<ol class="sk-toc-list">
  <li v-for="entry in toc" class="sk-toc-entry" :data-level="entry.level">
    <a :href="entry.href">
      <span v-if="entry.number" class="sk-toc-num">{{ entry.number }}</span>
      <span class="sk-toc-text">{{ entry.title }}</span>
      <span class="sk-toc-leader"></span>
      <span class="sk-toc-page" :data-for="entry.id"></span>
    </a>
  </li>
</ol>
`,
  "templates/footer.vue": `<div class="sk-chrome sk-page-footer footer">
  <span>{{ tokens.identity.companyName }}</span>
  <span>{{ doc.label }}</span>
  <strong>{{ page.number }} / {{ page.total }}</strong>
</div>
`,
  "styles.css": `/* The cover. mix() and onColor() follow the main colour, whatever it is changed to. */
.cover { display: flex; flex-direction: column; box-sizing: border-box; padding: 22mm 24mm 18mm; background: var(--d-bg); color: var(--d-heading); }
.cover::before { content: ""; position: absolute; inset: 0 auto 0 0; width: 9mm; background: var(--d-primary); }
.cover-from { font-family: var(--d-font-heading); font-size: 13pt; }
.cover-logo { display: block; height: var(--d-logo-h); max-width: 70mm; object-fit: contain; object-position: left; }
.cover-title { margin: auto 0; }
.cover-title h1 { margin: 0; font-family: var(--d-font-heading); font-weight: 700; line-height: 1.08; letter-spacing: -0.02em; overflow-wrap: break-word; text-wrap: balance; }
.cover-title p { margin: 5mm 0 0; font-size: 15pt; line-height: 1.35; color: var(--d-text); }
.cover-facts { display: flex; flex-wrap: wrap; gap: 5mm 12mm; margin: 0; padding-top: 6mm; border-top: 0.4mm solid {{ mix(tokens.colors.primary, tokens.colors.background, 0.6) }}; font-size: 9pt; line-height: 1.4; }
.cover-facts dt { color: var(--d-muted); }
.cover-facts dd { margin: 0; font-weight: 600; }
.cover-note { margin: 6mm 0 0; font-size: 9pt; color: var(--d-muted); }

/* The foot of every page */
.footer { font-size: 8.5pt; color: var(--d-muted); }
.footer strong { text-align: right; color: var(--d-heading); }
`,
  "CHANGELOG.md": changelog(),
});
