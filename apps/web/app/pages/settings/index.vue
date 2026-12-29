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
const { data, refresh } = mustLoad(await useFetch<Org>("/api/settings"));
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
    if ((sla.value[hi] ?? 0) > (sla.value[lo] ?? 0)) return `${SEVERITY_META[hi].label} findings have more time than ${SEVERITY_META[lo].label.toLowerCase()} ones. Is that intended?`;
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
    toast.success("Settings saved", { description: body.slaDays ? "New due dates apply to findings released from now on." : undefined });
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
  never: "PDFs open without a password. The choices made on engagements are kept in case you change this back.",
  choose: "The engagement lead turns it on in the engagement's settings.",
  always: "Every report PDF downloaded from now on has a password, including versions already delivered. Nobody can turn it off for an engagement.",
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
  <AppPage title="Organisation and SLAs" description="Settings that apply to everyone: name, languages, time to fix, risk acceptance, TODOs, report sharing and time away.">
    <form @submit.prevent="save">
      <SettingsSection title="Name" description="Shown in the sidebar, on the sign-in page and in emails. Report themes have their own company name.">
        <TextField v-model="form.orgName" label="Organisation name" :error="form.orgName.trim() ? null : 'Enter a name.'" />
      </SettingsSection>

      <SettingsSection title="Report language" description="The default for new engagements. The engagement lead can change it. Headings, dates and hyphenation follow the language.">
        <Select v-model="form.defaultLanguage" :options="languageOptions('reports', data!.defaultLanguage)" aria-label="Report language" class="sm:w-1/2" />
      </SettingsSection>

      <SettingsSection :title="$t('settings.appLanguage.title')" :description="$t('settings.appLanguage.about')">
        <Select v-model="form.appLanguage" :options="languageOptions('app', data!.appLanguage)" :aria-label="$t('settings.appLanguage.title')" class="sm:w-1/2" />
        <p v-if="languages?.pagesInEnglish" class="text-xs text-muted">{{ $t("app.languages.partly") }}</p>
      </SettingsSection>

      <SettingsSection title="Time to fix" description="Days to fix a finding after it is released, by severity. Each finding gets a due date when the report is delivered. Changes apply to findings released from now on.">
        <div class="@container">
          <table class="sk-table @max-sm:table-fixed @max-sm:[&_:is(th,td)]:px-1">
            <thead>
              <tr>
                <th class="@max-sm:w-[6.5rem] @sm:w-52">Severity</th>
                <th>Days to fix</th>
                <th class="w-11 text-right @[19rem]:w-16 @sm:w-20">
                  <span class="@max-[19rem]:sr-only">Due date</span>
                  <span aria-hidden="true" class="@[19rem]:hidden">On</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="s in SEVERITIES" :key="s">
                <td><SeverityBadge :severity="s" /></td>
                <td class="py-1.5">
                  <NumberField v-if="!form.off[s]" v-model="form.days[s]" class="w-full max-w-36 @max-[19rem]:[&_.sk-input>span]:hidden" :min="1" :max="3650" unit="days" :aria-label="`Days to fix ${SEVERITY_META[s].label.toLowerCase()} findings`" />
                  <span v-else class="text-sm text-muted">No due date</span>
                  <p v-if="slaErrors[s]" class="text-xs text-danger">{{ slaErrors[s] }}</p>
                </td>
                <td class="text-right">
                  <Switch :model-value="!form.off[s]" :aria-label="`Due date for ${SEVERITY_META[s].label.toLowerCase()} findings`" class="inline-flex min-h-11" @update:model-value="(v: boolean) => (form.off[s] = !v)" />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="orderWarning" class="flex items-start gap-1.5 text-xs text-warning"><Icon name="triangle-alert" :size="13" class="mt-px shrink-0" />{{ orderWarning }}</p>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-xs text-muted">{{ example ?? "High findings have no due date." }}</p>
          <Button size="xs" variant="ghost" :disabled="isDefault" @click="resetSla">Reset to defaults ({{ SEVERITIES.map((s) => data!.defaultSlaDays[s] ?? "none").join(", ") }})</Button>
        </div>
      </SettingsSection>

      <SettingsSection title="TODOs" description="Words that mark unfinished text in findings and reports. They are highlighted and counted, and you are warned before QA and before a report is delivered.">
        <TextField v-model="form.todoWords" label="Words" :placeholder="DEFAULT_TODO_WORDS" :maxlength="200" :help="todoWords(form.todoWords).length ? 'Separate them with commas. Upper and lower case matter, and code is ignored.' : 'Nothing is highlighted without any words.'" />
      </SettingsSection>

      <SettingsSection title="Risk acceptance" description="A system owner can accept the risk of a finding instead of fixing it, with a reason and an expiry date. When it expires, the finding reopens and the owner has to decide again.">
        <NumberField v-model="form.riskAcceptanceMaxDays" class="sm:w-1/2" label="Maximum duration" :min="1" :max="1825" unit="days" help="Owners choose an expiry date up to this many days ahead." />
        <p v-if="riskError" class="-mt-2 text-xs text-danger">{{ riskError }}</p>
      </SettingsSection>

      <SettingsSection title="PDF passwords" description="Protects report PDFs that are forwarded or sent to the wrong person. Each engagement has its own password. The team, and everyone who can open the delivered report, can look it up.">
        <Segmented
          v-model="form.pdfPasswords"
          :options="[
            { label: 'Never', value: 'never' },
            { label: 'Per engagement', value: 'choose' },
            { label: 'Always', value: 'always' },
          ]"
          aria-label="Whether PDFs have a password"
          class="self-start"
        />
        <p class="text-xs text-muted">{{ PDF_MODES[form.pdfPasswords] }}</p>
        <Notice v-if="form.pdfPasswords !== 'never'">
          Word files have no password. {{ data!.wordRoles.length ? `These roles can download reports as Word: ${list(data!.wordRoles)}.` : "No role can download reports as Word." }}
          <NuxtLink v-if="can('users.manage')" to="/settings/roles" class="font-medium underline underline-offset-2">Change this under Roles</NuxtLink>
        </Notice>
      </SettingsSection>

      <SettingsSection title="Report links" description="Lets the people who deliver a report share it with somebody who has no account. The link has a password and an expiry date, and gives access to that one PDF only.">
        <Switch v-model="form.reportLinks" label="Allow sharing delivered reports by link" />
        <template v-if="form.reportLinks">
          <NumberField v-model="form.reportLinkDays" class="sm:w-1/2" label="Maximum link duration" :min="1" :max="REPORT_LINK_DAYS_MAX" unit="days" :help="`${Math.min(REPORT_LINK_DAYS, form.reportLinkDays || REPORT_LINK_DAYS)} days is the default. If you lower the maximum, existing links expire sooner too.`" />
          <p v-if="linkError" class="-mt-2 text-xs text-danger">{{ linkError }}</p>
        </template>
        <p v-else-if="data!.reportLinks" class="text-xs text-muted">Existing links stop working at once. If you turn this back on, links that haven't expired work again.</p>
      </SettingsSection>

      <SettingsSection title="Customer letter" description="A letter the customer can show to others as proof of the pentest. It says what was tested, when, and how many findings are fixed, without any details about them.">
        <Switch v-model="form.customerLetter" label="Allow customer letters" />
        <p class="text-xs text-muted">You find it in the ⋯ menu on the Report tab once the report is delivered.</p>
      </SettingsSection>

      <SettingsSection title="Time away" description="Testers add their holidays, conferences and training from the menu under their name, or a plugin syncs them from your HR system. The people who plan tests see them in the calendar.">
        <Switch v-model="form.timeAway" label="Let testers add time away" />
        <p class="text-xs text-muted">Deleted {{ AWAY_KEPT_DAYS }} days after it ends. Don't use it for sick leave: in many countries that is health information with its own legal rules.</p>
      </SettingsSection>

      <SaveBar :dirty="dirty" :disabled="!valid" :saving="saving" />
    </form>
  </AppPage>
</template>
