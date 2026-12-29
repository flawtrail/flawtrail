// What the theme code editor's reference panel lists, on top of what every
// component template can use (../custom/reference.ts).

import { SECTION_ROLES } from "@flawtrail/core";

export const THEME_REFERENCE = {
  templates: [
    { name: "document", description: "The pages, in order: <report-page> for a fixed page, <report-flow> for content that runs over as many pages as it needs. Without it the built-in cover, contents and body are used." },
    { name: "NAME.docx", description: "Stands in for NAME in Word files, such as cover.docx.vue." },
    { name: "components/NAME", description: "A component. With the name of a built-in one, such as severity-summary, it changes how that is drawn: component holds what that one works out, and component.values what the report chose. <severity-summary /> in there is still the built-in one. With any other name it is the theme's own, <theme-NAME>." },
    { name: "header, footer", description: "Drawn on every page except covers. Reads page.number and page.total. Give the outer element the classes sk-chrome and sk-page-header (or sk-page-footer), or position it yourself." },
    { name: "background", description: "Drawn behind every page, covers included: bars, frames, a pattern." },
    { name: "finding", description: "How one finding is printed, everywhere it appears. Reads finding." },
    { name: "anything else", description: "A partial. <theme-NAME :value=\"…\" /> prints it, and it reads its attributes as props.value." },
  ],
  tags: [
    { name: '<report-page kind="cover">', description: "One page. A cover has no page number, header or footer; leave kind out for an ordinary page. Anything taller than the page is cut off." },
    { name: '<report-flow kind="toc">', description: 'Content split over pages. kind="toc" for the contents; leave it out for the body.' },
    { name: "<report-body />", description: "The report as written. :section=\"sections[0].id\" prints one main section, and role=\"executive-summary\" the ones with that role." },
    { name: "<report-rich :content />", description: "Formatted text, such as finding.description." },
    { name: '<report-code language="http" :content />', description: "Code with its syntax coloured, inside <pre><code class=\"hljs\">. http is a raw request or response; json, xml, bash, sql and the other code block languages work too. Left out: the language it looks like. plaintext leaves it as it is." },
    { name: '<span :data-for="entry.id">', description: "Gets the number of the page that heading ends up on." },
  ],
  scope: [
    { name: "s", description: "The settings this theme declares in settings.json, by key. Images are URLs, sides are a list." },
    { name: "tokens", description: "Every built-in theme value, such as tokens.identity.companyName, tokens.identity.logo or tokens.colors.primary." },
    { name: "cover", description: "{ layout, logo, image, label, rows: [{ label, value, chip }] }: the details chosen for the cover." },
    { name: "toc", description: "[{ id, href, level, number, title }]" },
    { name: "sections", description: `[{ id, number, title, role }]: the report's main sections. role is ${SECTION_ROLES.join(", ")}, or empty.` },
    { name: "findings / finding", description: "{ ref, title, href, severity, severityLabel, ratingNote, cvss, cwe, owasp, system, affected, fields, asked, plugins, status, statusLabel, description, impact, steps, recommendation, references, evidence, retest }, most severe first. ratingNote is a sentence for when the testers rated a finding above or below its CVSS score, else empty. fields holds what the theme asks for on findings, as text by key, such as finding.fields.floor. asked is the same as a list, only what is filled in: [{ key, label, text, value, url }]. plugins holds what plugins stored for reports, such as finding.plugins.attack?.techniques." },
    { name: "component", description: "In a built-in component that the theme draws its own way: what that one works out. component.values holds what the report chose." },
    { name: "page", description: "{ number, total, kind, index, first } in header, footer and background." },
    { name: "watermark", description: "The watermark text, or null. The watermark itself is always drawn for you." },
  ],
  css: [
    { name: "{{ s.accent }}", description: "A value" },
    { name: "{{#if s.compact}} … {{else}} … {{/if}}", description: "Rules that depend on a setting; {{#elif …}} works too" },
    { name: "{{#each list as item}} … {{/each}}", description: "Repeat rules; item_index counts from 0" },
  ],
} as const;
