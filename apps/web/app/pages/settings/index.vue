<script setup lang="ts">
import { AWAY_KEPT_DAYS, DEFAULT_TODO_WORDS, REPORT_LINK_DAYS, REPORT_LINK_DAYS_MAX, SEVERITIES, SEVERITY_META, todoWords, type PdfPasswordMode, type Severity, type SlaDays } from "@flawtrail/core";

useHead({ title: "Organisation and SLAs" });

interface Org {
  orgName: string;
  defaultLanguage: string;
  appLanguage: string;
  passwordLogin: boolean;
  slaDays: SlaDays;
  defaultSlaDays: SlaDays;
  riskAcceptanceMaxDays: number;
  todoWords: string;
  timeAway: boolean;
  customerLetter: boolean;
  pdfPasswords: PdfPasswordMode;
  wordRoles: string[];
  reportLinks: boolean;
  reportLinkDays: number;
}
const { data, refresh } = await useFetch<Org>("/api/settings");
const { languages, options: languageOptions } = await useLanguages();

// The SLA form keeps "no deadline" apart from the number, so switching a
// severity off and on again brings its old number back.
interface Form {
  orgName: string;
  defaultLanguage: string;
  appLanguage: string;
  days: Record<Severity, number>;
  off: Record<Severity, boolean>;
  riskAcceptanceMaxDays: number;
  todoWords: string;
  timeAway: boolean;
  customerLetter: boolean;
  pdfPasswords: PdfPasswordMode;
  reportLinks: boolean;
  reportLinkDays: number;
}
function toForm(o: Org): Form {
  const days = {} as Record<Severity, number>;
  const off = {} as Record<Severity, boolean>;
  for (const s of SEVERITIES) {
    days[s] = o.slaDays[s] ?? o.defaultSlaDays[s] ?? 365;
    off[s] = o.slaDays[s] === null;
  }
  return { orgName: o.orgName, defaultLanguage: o.defaultLanguage, appLanguage: o.appLanguage, days, off, riskAcceptanceMaxDays: o.riskAcceptanceMaxDays, todoWords: o.todoWords, timeAway: o.timeAway, customerLetter: o.customerLetter, pdfPasswords: o.pdfPasswords, reportLinks: o.reportLinks, reportLinkDays: o.reportLinkDays };
}
const form = reactive<Form>(toForm(data.value!));
watch(data, (d) => d && Object.assign(form, toForm(d)));

const sla = computed<SlaDays>(() => Object.fromEntries(SEVERITIES.map((s) => [s, form.off[s] ? null : Math.round(form.days[s] || 0)])) as SlaDays);
const slaChanged = computed(() => !!data.value && SEVERITIES.some((s) => sla.value[s] !== data.value!.slaDays[s]));
const isDefault = computed(() => !!data.value && SEVERITIES.every((s) => sla.value[s] === data.value!.defaultSlaDays[s]));
const slaErrors = computed(() =>
  Object.fromEntries(SEVERITIES.map((s) => [s, !form.off[s] && !(form.days[s] >= 1 && form.days[s] <= 3650) ? "Between 1 and 3650 days." : null])) as Record<Severity, string | null>,
);
// A more severe finding should never get longer to be fixed than a lesser one.
const orderWarning = computed(() => {
  const set = SEVERITIES.filter((s) => sla.value[s] !== null);
  for (let i = 1; i < set.length; i++) {
    const hi = set[i - 1]!;
    const lo = set[i]!;
    if ((sla.value[hi] ?? 0) > (sla.value[lo] ?? 0)) return `${SEVERITY_META[hi].label} findings get longer than ${SEVERITY_META[lo].label.toLowerCase()} ones. Is that intended?`;
  }
  return null;
});
const riskError = computed(() => (!(form.riskAcceptanceMaxDays >= 1 && form.riskAcceptanceMaxDays <= 1825) ? "Between 1 and 1825 days (five years)." : null));

const linkError = computed(() => (!(form.reportLinkDays >= 1 && form.reportLinkDays <= REPORT_LINK_DAYS_MAX) ? `Between 1 and ${REPORT_LINK_DAYS_MAX} days.` : null));

const dirty = computed(
  () =>
    !!data.value &&
    (form.orgName.trim() !== data.value.orgName || form.defaultLanguage !== data.value.defaultLanguage || form.appLanguage !== data.value.appLanguage || slaChanged.value || form.riskAcceptanceMaxDays !== data.value.riskAcceptanceMaxDays || form.todoWords.trim() !== data.value.todoWords || form.timeAway !== data.value.timeAway || form.customerLetter !== data.value.customerLetter || form.pdfPasswords !== data.value.pdfPasswords || form.reportLinks !== data.value.reportLinks || form.reportLinkDays !== data.value.reportLinkDays),
);
const valid = computed(() => !!form.orgName.trim() && !riskError.value && !linkError.value && SEVERITIES.every((s) => !slaErrors.value[s]));
const saving = ref(false);
const { refresh: refreshMe, can } = useMe();
const { load } = useWorkspace();

async function save() {
  if (!valid.value) return;
  saving.value = true;
  try {
    const d = data.value!;
    const body: Record<string, unknown> = {};
    if (form.orgName.trim() !== d.orgName) body.orgName = form.orgName.trim();
    if (form.defaultLanguage !== d.defaultLanguage) body.defaultLanguage = form.defaultLanguage;
    if (form.appLanguage !== d.appLanguage) body.appLanguage = form.appLanguage;
    if (slaChanged.value) body.slaDays = sla.value;
    if (form.riskAcceptanceMaxDays !== d.riskAcceptanceMaxDays) body.riskAcceptanceMaxDays = Math.round(form.riskAcceptanceMaxDays);
    if (form.todoWords.trim() !== d.todoWords) body.todoWords = form.todoWords;
    if (form.timeAway !== d.timeAway) body.timeAway = form.timeAway;
    if (form.customerLetter !== d.customerLetter) body.customerLetter = form.customerLetter;
    if (form.pdfPasswords !== d.pdfPasswords) body.pdfPasswords = form.pdfPasswords;
    if (form.reportLinks !== d.reportLinks) body.reportLinks = form.reportLinks;
    if (form.reportLinkDays !== d.reportLinkDays) body.reportLinkDays = Math.round(form.reportLinkDays);
    await api("/api/settings", { method: "PATCH", body });
    await Promise.all([refresh(), refreshMe(), load(true)]);
    toast.success("Settings saved", { description: body.slaDays ? "New deadlines apply to findings released from now on." : undefined });
  } finally {
    saving.value = false;
  }
}
function resetSla() {
  for (const s of SEVERITIES) {
    const v = data.value!.defaultSlaDays[s];
    form.off[s] = v === null;
    if (v !== null) form.days[s] = v;
  }
}
const list = (names: string[]) => new Intl.ListFormat("en-GB").format(names);
const PDF_MODES: Record<PdfPasswordMode, string> = {
  never: "PDFs open without a password. What engagements chose is kept, in case you change this back.",
  choose: "Whoever leads an engagement turns it on in its settings.",
  always: "Every PDF of a report gets one, from now on, also of versions delivered before. Nobody can turn it off for an engagement.",
};
const example = computed(() => {
  const days = sla.value.high;
  if (days === null) return null;
  const released = new Date();
  const due = new Date(released.getTime() + days * 86_400_000);
  return `A high finding released today is due ${formatDate(due, { day: "numeric", month: "long", year: "numeric" })}.`;
});
</script>

<template>
  <AppPage title="Organisation and SLAs" description="Settings that apply to everyone: your name, the default report language, how long owners have to fix findings, how long a risk may be accepted, which words mark a TODO, passwords on PDFs, links to reports, the customer letter, and whether people can add when they are away.">
    <form @submit.prevent="save">
      <SettingsSection title="Name" description="Shown in the workspace header, on the sign-in page and in notifications. Report themes carry their own company name.">
        <TextField v-model="form.orgName" label="Organisation name" :error="form.orgName.trim() ? null : 'Enter a name.'" />
      </SettingsSection>

      <SettingsSection title="Report language" description="New engagements write their reports in this language. The engagement lead can change it; headings, dates and hyphenation follow it.">
        <Select v-model="form.defaultLanguage" :options="languageOptions('reports', data!.defaultLanguage)" aria-label="Report language" class="sm:w-1/2" />
      </SettingsSection>

      <SettingsSection :title="$t('settings.appLanguage.title')" :description="$t('settings.appLanguage.about')">
        <Select v-model="form.appLanguage" :options="languageOptions('app', data!.appLanguage)" :aria-label="$t('settings.appLanguage.title')" class="sm:w-1/2" />
        <p v-if="languages?.pagesInEnglish" class="text-xs text-muted">{{ $t("app.languages.partly") }}</p>
      </SettingsSection>

      <SettingsSection title="Fix deadlines" description="Days from release to fix, by severity. When a report is delivered, each released finding gets a due date; owners see it, and overdue findings stand out everywhere. Changes apply to findings released from now on.">
        <div class="@container">
          <table class="sk-table @max-sm:table-fixed @max-sm:[&_:is(th,td)]:px-1">
            <thead>
              <tr>
                <th class="@max-sm:w-[6.5rem] @sm:w-52">Severity</th>
                <th>Days to fix</th>
                <th class="w-11 text-right @[19rem]:w-16 @sm:w-20">
                  <span class="@max-[19rem]:sr-only">Deadline</span>
                  <span aria-hidden="true" class="@[19rem]:hidden">On</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="s in SEVERITIES" :key="s">
                <td><SeverityBadge :severity="s" /></td>
                <td class="py-1.5">
                  <NumberField v-if="!form.off[s]" v-model="form.days[s]" class="w-full max-w-36 @max-[19rem]:[&_.sk-input>span]:hidden" :min="1" :max="3650" unit="days" :aria-label="`Days to fix ${SEVERITY_META[s].label.toLowerCase()} findings`" />
                  <span v-else class="text-sm text-muted">No deadline</span>
                  <p v-if="slaErrors[s]" class="text-xs text-danger">{{ slaErrors[s] }}</p>
                </td>
                <td class="text-right">
                  <Switch :model-value="!form.off[s]" :aria-label="`Deadline for ${SEVERITY_META[s].label.toLowerCase()} findings`" class="inline-flex min-h-11" @update:model-value="(v: boolean) => (form.off[s] = !v)" />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="orderWarning" class="flex items-start gap-1.5 text-xs text-warning"><Icon name="triangle-alert" :size="13" class="mt-px shrink-0" />{{ orderWarning }}</p>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-xs text-muted">{{ example ?? "High findings have no deadline." }}</p>
          <Button size="xs" variant="ghost" :disabled="isDefault" @click="resetSla">Use the defaults ({{ SEVERITIES.map((s) => data!.defaultSlaDays[s] ?? "none").join(", ") }})</Button>
        </div>
      </SettingsSection>

      <SettingsSection title="TODOs" description="Words in findings and reports that mean something is still to be written. They are highlighted and counted, and there is a warning before QA and before a report is delivered.">
        <TextField v-model="form.todoWords" label="Words that count" :placeholder="DEFAULT_TODO_WORDS" :maxlength="200" :help="todoWords(form.todoWords).length ? 'With commas between them, in the capitals you write them in. Code is left alone.' : 'Without any words, nothing is highlighted.'" />
      </SettingsSection>

      <SettingsSection title="Risk acceptance" description="A system owner can accept the risk of a finding instead of fixing it, with a reason and an end date. When it ends, the finding opens again and its owner is asked to decide anew.">
        <NumberField v-model="form.riskAcceptanceMaxDays" class="sm:w-1/2" label="Longest acceptance" :min="1" :max="1825" unit="days" help="Owners choose an end date up to this many days ahead." />
        <p v-if="riskError" class="-mt-2 text-xs text-danger">{{ riskError }}</p>
      </SettingsSection>

      <SettingsSection title="PDF passwords" description="A PDF is easily sent on, or sent to the wrong address. With a password nobody can open it without knowing that too. Each engagement has its own, which the team and those who can open the delivered report can look up.">
        <Segmented
          v-model="form.pdfPasswords"
          :options="[
            { label: 'Never', value: 'never' },
            { label: 'Each engagement decides', value: 'choose' },
            { label: 'Always', value: 'always' },
          ]"
          aria-label="Whether PDFs have a password"
          class="self-start"
        />
        <p class="text-xs text-muted">{{ PDF_MODES[form.pdfPasswords] }}</p>
        <Notice v-if="form.pdfPasswords !== 'never'">
          Word files have no password. {{ data!.wordRoles.length ? `These roles can download reports as Word: ${list(data!.wordRoles)}.` : "No role can download reports as Word." }}
          <NuxtLink v-if="can('users.manage')" to="/settings/roles" class="font-medium underline underline-offset-2">Change that under Roles</NuxtLink>
        </Notice>
      </SettingsSection>

      <SettingsSection title="Reports by link" description="Off unless you turn it on. Whoever delivers a report can then make a link to it for somebody without an account. It asks for a password, gives them that one PDF, and ends on a date.">
        <Switch v-model="form.reportLinks" label="Delivered reports can be shared by link" />
        <template v-if="form.reportLinks">
          <NumberField v-model="form.reportLinkDays" class="sm:w-1/2" label="Longest time a link works" :min="1" :max="REPORT_LINK_DAYS_MAX" unit="days" :help="`${Math.min(REPORT_LINK_DAYS, form.reportLinkDays || REPORT_LINK_DAYS)} days are suggested. Links that exist end sooner too when you make this shorter.`" />
          <p v-if="linkError" class="-mt-2 text-xs text-danger">{{ linkError }}</p>
        </template>
        <p v-else-if="data!.reportLinks" class="text-xs text-muted">Links that exist stop working at once. Those that haven't ended by then work again when you turn this back on.</p>
      </SettingsSection>

      <SettingsSection title="Customer letter" description="Off unless you turn it on. Whoever delivers a report can then make a letter to go with it: what was tested, when, and how many findings are fixed. It has none of the details, so the customer can show it to others who ask for a pentest.">
        <Switch v-model="form.customerLetter" label="Reports can have a customer letter" />
        <p class="text-xs text-muted">It is under the three dots on the Report tab, once the report is delivered.</p>
      </SettingsSection>

      <SettingsSection title="Time away" description="Off unless you turn it on. Everybody who tests can then add their holidays, conferences and training, from the menu under their name, or a plugin brings it from your HR system. Whoever plans tests sees it in the calendar.">
        <Switch v-model="form.timeAway" label="People can add when they are away" />
        <p class="text-xs text-muted">It is deleted {{ AWAY_KEPT_DAYS }} days after it ends. There is no place for a reason, and it isn't for sick leave: in many countries that is health information with rules of its own.</p>
      </SettingsSection>

      <SaveBar :dirty="dirty" :disabled="!valid" :saving="saving" />
    </form>
  </AppPage>
</template>
