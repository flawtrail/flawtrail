import type { Meta } from "@storybook/vue3-vite";
import { computed, ref } from "vue";
import { show } from "../show";

const meta: Meta = { title: "UI/Inputs" };
export default meta;

const LANGUAGES = [{ label: "English", value: "en" }, { label: "Norsk bokmål", value: "nb" }];
const FONTS = [
  { label: "Schibsted Grotesk", value: "Schibsted Grotesk", font: "Schibsted Grotesk Variable" },
  { label: "Source Serif 4", value: "Source Serif 4", font: "Source Serif 4 Variable" },
  { label: "Inter", value: "Inter", font: "Inter Variable" },
];
const SWATCHES = [{ label: "This theme", colors: ["#1f5a6e", "#3e6b52", "#d9952f", "#a8443a", "#172026"] }];

/** Several in one form, to see that they stand together. */
export const Form = show(
  `<div class="grid max-w-md gap-5">
    <TextField v-model="title" label="Title" />
    <TextField v-model="email" label="Email" icon="mail" placeholder="name@nordlys-energi.example" error="Use a work address" />
    <TextArea v-model="notes" label="Notes" help="Shown under the cover title." />
    <Select v-model="lang" label="Language" :options="LANGUAGES" />
    <DatePicker v-model="date" label="Delivered on" />
    <Switch v-model="justify" label="Justify text" help="Aligns both edges of paragraphs." />
    <Checkbox v-model="hyphenate" label="Hyphenate" />
    <NumberField v-model="size" label="Body size" unit="pt" :step="0.5" :min="7" :max="16" :precision="1" />
    <Slider v-model="opacity" label="Overlay" :format="(v) => Math.round(v * 100) + ' %'" />
    <ColorField v-model="color" label="Primary colour" :swatches="SWATCHES" />
  </div>`,
  () => ({ LANGUAGES, SWATCHES, title: ref("Customer portal"), email: ref(""), notes: ref("The numbers are from the retest."), lang: ref("en"), date: ref("2026-11-20"), justify: ref(true), hyphenate: ref(false), size: ref(10.5), opacity: ref(0.4), color: ref("#1f5a6e") }),
);

export const TextField = show(
  `<div class="grid max-w-md gap-5">
    <TextField v-model="name" label="Name" help="What people see in lists." />
    <TextField label="Search" icon="search" placeholder="Search findings" />
    <TextField label="Response time" type="number" suffix="ms" model-value="250" />
    <TextField label="Address" model-value="portal.nordlys" error="Start the address with https://." />
    <TextField label="Reference" model-value="PT-26-014" disabled />
    <TextField label="Tool" :suggestions="['nmap', 'ffuf', 'Burp Repeater']" help="Offers what was used before while you type." />
    <TextField aria-label="Search systems" size="sm" icon="search" placeholder="Small, without a label" />
  </div>`,
  () => ({ name: ref("Customer portal") }),
);

/** Reads 1405, 9.30 and 2:05 pm too. Arrow up and down change the minute, with Shift the hour. */
export const TimeField = show(
  `<div class="grid max-w-md gap-5">
    <TimeField v-model="start" label="Started" />
    <TimeField label="Ended" help="Leave it empty when it still runs." />
    <TimeField label="Ended" model-value="25:10" error="Write a time like 14:05." />
    <TimeField label="Started" model-value="09:30" disabled />
  </div>`,
  () => ({ start: ref("14:05") }),
);

/** Offers what was written before, and takes anything else as well. Clicking it shows the whole list. */
export const SuggestField = show(
  `<div class="grid max-w-md gap-5">
    <SuggestField v-model="tool" label="Tool" :suggestions="tools" placeholder="nmap, Burp Repeater, phone call" />
    <SuggestField label="Time zone" model-value="Europe/Osol" :suggestions="['Europe/Oslo', 'Europe/London']" error="There is no such time zone." />
    <SuggestField label="Target" model-value="portal.nordlys.example" :suggestions="[]" disabled />
  </div>`,
  () => ({ tool: ref(""), tools: ["nmap", "Burp Repeater", "Nuclei", "curl", "testssl.sh"] }),
);

/** A search that offers something while one writes. What is written stays until one of these is taken, and Enter alone searches for it. */
export const SearchField = show(
  `<div class="grid max-w-md gap-5">
    <SearchField v-model="text" v-model:open="open" :items="found" label="Search IP or hostname" help="Write a part of a name or an address, or a filter:" shortcut="/" @take="(i) => ((text = i.id), (open = false))">
      <template #item="{ item }"><span class="min-w-0 flex-1 truncate">{{ item.label }}</span><span class="shrink-0 font-mono text-xs text-muted">{{ item.id }}</span></template>
    </SearchField>
    <SearchField v-model="choice" :items="choices" inline label="Choose a filter" placeholder="Type to filter" @take="(i) => choice = i.label" />
    <SearchField model-value="nothing like it" :items="[]" label="Search IP or hostname" />
  </div>`,
  () => {
    const text = ref("");
    const items = [{ id: "port:443", label: "Open port" }, { id: "service:SSH", label: "Service" }, { id: "software:nginx", label: "Software" }, { id: "tag:PCI", label: "Tag" }];
    const choice = ref("");
    const matches = (query: string) => items.filter((i) => `${i.label} ${i.id}`.toLowerCase().includes(query.toLowerCase()));
    return { text, choice, open: ref(false), found: computed(() => matches(text.value)), choices: computed(() => matches(choice.value)) };
  },
);

export const TextArea = show(
  `<div class="grid max-w-md gap-5">
    <TextArea v-model="text" label="Summary" help="Two or three sentences for the system owner." />
    <TextArea label="Reason" placeholder="Why the risk is accepted" error="Write a reason." :rows="2" />
    <TextArea label="Request" mono model-value="GET /api/invoices/1042 HTTP/1.1&#10;Host: portal.nordlys-energi.example" />
    <TextArea label="Notes" model-value="Only the team can write here." disabled :rows="2" />
  </div>`,
  () => ({ text: ref("A signed-in customer can read the invoices of every other customer by changing the number in the address.") }),
);

export const Select = show(
  `<div class="grid max-w-md gap-5">
    <Select v-model="lang" label="Language" :options="LANGUAGES" help="The language of the report." />
    <Select v-model="font" label="Heading font" :options="FONTS" />
    <Select v-model="role" label="Role" placeholder="Choose a role" :options="[{ label: 'Lead tester', value: 'lead', icon: 'crown', description: 'Runs the engagement and delivers the report' }, { label: 'Tester', value: 'tester', icon: 'bug', description: 'Writes findings' }, { label: 'Observer', value: 'observer', icon: 'eye', description: 'Only reads', disabled: true }]" />
    <Select v-model="person" label="With headings" placeholder="Add a person" :options="[{ label: 'Jonas Berg', value: 'jonas', group: 'Pentester', description: 'Free on these days' }, { label: 'Aisha Rahman', value: 'aisha', group: 'Pentester', description: 'On PT-27-004 (8 Feb – 19 Feb)' }, { label: 'Lars Eriksen', value: 'lars', group: 'External consultant', description: 'Free on these days · Fjord Security AS' }]" />
    <Select model-value="en" label="Not yours to change" :options="LANGUAGES" disabled />
    <div class="flex items-center gap-2 text-sm text-muted">Sorted by <Select v-model="sort" variant="quiet" size="xs" aria-label="Sort by" :options="[{ label: 'Severity', value: 'severity' }, { label: 'Last changed', value: 'changed' }]" /></div>
    <p class="text-body text-ink-2">In a sentence: remind me when <Select v-model="when" variant="words" aria-label="When to remind you" :options="[{ label: 'a deadline is close', value: 'due' }, { label: 'a finding is released', value: 'released' }, { label: 'a retest passes', value: 'fixed' }]" />, and not before.</p>
    <p class="font-display text-2xl font-bold tracking-tight text-ink">Reports in <Select v-model="lang" variant="words" aria-label="Language of the reports" :options="LANGUAGES" /></p>
  </div>`,
  () => ({ LANGUAGES, FONTS, lang: ref("en"), font: ref("Source Serif 4"), role: ref(null), person: ref(null), sort: ref("severity"), when: ref("due") }),
);

export const DatePicker = show(
  `<div class="grid max-w-md gap-5">
    <DatePicker v-model="day" label="Accepted until" help="At most a year from now." />
    <DatePicker v-model="from" v-model:end="to" range label="Testing window" />
    <DatePicker v-model="from" v-model:end="to" range label="With days that don't suit" :taken="[{ start: '2026-11-16', end: '2026-11-27', note: 'Jonas Berg is on PT-26-018' }, { start: '2026-11-05', end: '2026-11-06', note: 'Aisha Rahman is on PT-26-016' }]" />
    <DatePicker v-model="late" v-model:end="early" range label="Testing window" error="Ends before it starts." />
    <DatePicker range presets aria-label="Date range" placeholder="All dates" />
    <DatePicker model-value="2026-11-20" label="Delivered on" disabled />
    <DatePicker variant="quiet" aria-label="Visited" placeholder="Not set" />
  </div>`,
  () => ({ day: ref("2027-03-01"), from: ref("2026-11-02"), to: ref("2026-11-20"), late: ref("2026-11-20"), early: ref("2026-11-02") }),
);

export const NumberField = show(
  `<div class="grid max-w-xs gap-5">
    <NumberField v-model="size" label="Body size" unit="pt" :step="0.5" :min="7" :max="16" :precision="1" help="From 7 to 16." />
    <NumberField :model-value="30" label="Days to fix" unit="days" disabled />
  </div>`,
  () => ({ size: ref(10.5) }),
);

export const Slider = show(
  `<div class="grid max-w-xs gap-5"><Slider v-model="overlay" label="Overlay" :format="(v) => Math.round(v * 100) + ' %'" /><Slider v-model="width" label="Line width" :min="1" :max="8" :step="1" :format="(v) => v + ' px'" /></div>`,
  () => ({ overlay: ref(0.4), width: ref(2) }),
);

export const Checkbox = show(
  `<div class="grid max-w-md gap-4">
    <Checkbox v-model="on" label="Tell the system owner" />
    <Checkbox :model-value="false" label="Show it in the report" help="It goes in the appendix with the other evidence." />
    <Checkbox model-value label="Encrypt the file" disabled />
    <Checkbox :model-value="false" some label="Choose all: some of them are chosen" />
  </div>`,
  () => ({ on: ref(true) }),
);

export const Switch = show(
  `<div class="grid max-w-md gap-4">
    <Switch v-model="on" label="Justify text" help="Aligns both edges of paragraphs." />
    <Switch :model-value="false" label="Hyphenate" size="md" />
    <Switch model-value label="Two steps to sign in" help="Your organisation asks for it." disabled />
  </div>`,
  () => ({ on: ref(true) }),
);

export const Segmented = show(
  `<div class="grid justify-items-start gap-4">
    <Segmented v-model="align" aria-label="Alignment" :options="[{ label: 'Left', value: 'left', icon: 'align-left' }, { label: 'Centre', value: 'center', icon: 'align-center' }]" />
    <Segmented v-model="align" aria-label="Alignment" icon-only :options="[{ label: 'Left', value: 'left', icon: 'align-left' }, { label: 'Centre', value: 'center', icon: 'align-center' }]" />
    <Segmented v-model="show" aria-label="Show" size="xs" :options="[{ label: 'Open', value: 'open' }, { label: 'Closed', value: 'closed' }, { label: 'All', value: 'all' }]" />
    <Segmented v-model="show" aria-label="Show" full class="w-80" :options="[{ label: 'Open', value: 'open' }, { label: 'Closed', value: 'closed' }, { label: 'All', value: 'all' }]" />
  </div>`,
  () => ({ align: ref("left"), show: ref("open") }),
);

export const ColorField = show(
  `<div class="grid max-w-xs gap-5"><ColorField v-model="color" label="Primary colour" :swatches="SWATCHES" help="Headings and the cover." /><ColorField v-model="muted" label="Secondary text" :against="{ is: 'background', color: '#ffffff', label: 'the page' }" /><ColorField v-model="none" label="Nothing chosen" /><ColorField v-model="color" label="Compact" compact /></div>`,
  () => ({ SWATCHES, color: ref("#1f5a6e"), muted: ref("#a3adb2"), none: ref("") }),
);

/** The label, the help and the error around something that has none of its own. */
export const Field = show(`
  <div class="grid max-w-md gap-5">
    <Field label="Logo" help="PNG or SVG, up to 2 MB."><Button icon="upload">Upload</Button></Field>
    <Field label="Picture" error="That file isn't a picture."><Button icon="upload">Upload</Button></Field>
    <Field label="Status" inline><StatusMark tone="success" label="Published" /></Field>
  </div>`);

export const CodeEditor = show(
  `<div class="grid max-w-2xl gap-5">
    <CodeEditor v-model="vue" language="vue" aria-label="Template" :errors="[{ line: 3, column: 5, message: 'The element <strong> has no end tag.' }]" />
    <CodeEditor v-model="css" language="css" aria-label="Styles" min-height="6rem" />
    <CodeEditor :model-value="sample" language="json" aria-label="JSON response sample" readonly min-height="6rem" />
    <CodeEditor model-value="Only to read." language="text" aria-label="Read only" readonly min-height="3rem" />
  </div>`,
  () => ({ sample: JSON.stringify({ id: "acct_4127", active: true, balance: 125, currency: "NOK" }, null, 2), vue: ref('<div class="callout">\n  <p>{{ props.title }}</p>\n  <strong>{{ report.findings.length }} findings\n</div>'), css: ref(".callout {\n  border-left: 3px solid var(--primary);\n  padding: 0 4mm;\n}") }),
);
