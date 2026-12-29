<script setup lang="ts">
import { APP_TITLE_MAX, CORNER_SIZES, DEFAULT_ACCENT, SIGN_IN_TEXT_MAX, TYPEFACES, USUAL_LOOK, accentShades, fontStack, lookOf, lookVars, type AssetRef, type Look } from "@flawtrail/core";
import { Button, ColorField, Icon, Segmented, Select, TextField, toast } from "@flawtrail/ui";

// How Flawtrail itself looks here, for everyone. How reports look is a theme's
// business (settings/themes), and text size and the like are each person's own
// (settings/display).

useHead({ title: "Appearance" });

interface Saved {
  appTitle: string;
  accentColor: string;
  tone: string;
  menuStyle: string;
  corners: string;
  typeface: string;
  colorMode: string;
  signInText: string;
  logoId: string | null;
  logoDarkId: string | null;
  tabIconId: string | null;
  signInImageId: string | null;
}
const { data, refresh } = mustLoad(await useFetch<Saved>("/api/settings"));
const { load } = useBrand();
const { appName } = useRuntimeConfig().public;

const assetRef = (assetId: string | null): AssetRef => (assetId ? { assetId } : null);
const toForm = (o: Saved) => ({
  look: lookOf({ ...o, accent: o.accentColor, menu: o.menuStyle }),
  title: o.appTitle,
  logo: assetRef(o.logoId),
  logoDark: assetRef(o.logoDarkId),
  icon: assetRef(o.tabIconId),
  signInImage: assetRef(o.signInImageId),
  signInText: o.signInText,
});
const form = reactive(toForm(data.value!));
const dirty = computed(() => JSON.stringify(form) !== JSON.stringify(toForm(data.value!)));
const usual = computed(() => JSON.stringify(form.look) === JSON.stringify(USUAL_LOOK));

const COLORS = [
  { label: "Violet", value: DEFAULT_ACCENT },
  { label: "Blue", value: "#2563c9" },
  { label: "Teal", value: "#0f6e75" },
  { label: "Green", value: "#2c7a3f" },
  { label: "Amber", value: "#a85a08" },
  { label: "Plum", value: "#9c2f7a" },
  { label: "Graphite", value: "#3c4454" },
];
const adjusted = computed(() => accentShades(form.look.accent).light["--sk-accent"] !== form.look.accent);
/** The colours a choice would give, for its small picture. */
const colours = (change: Partial<Look>, part: "page" | "menu" = "page") => lookVars({ ...form.look, ...change }, "light")[part];
// A select can't hold an empty value.
const USUAL_FONTS = "usual";
const typeface = computed({ get: () => form.look.typeface || USUAL_FONTS, set: (v) => (form.look.typeface = v === USUAL_FONTS ? "" : v) });
const fonts = [{ label: "Default (Inter, with Manrope for headings)", value: USUAL_FONTS, font: undefined }, ...TYPEFACES.map((f) => ({ label: f, value: f, font: fontStack(f) }))];

const shown = ref<"app" | "sign-in">("app");
const pictures = computed(() => ({ logo: form.logo?.assetId, logoDark: form.logoDark?.assetId, icon: form.icon?.assetId, signIn: form.signInImage?.assetId }));

const saving = ref(false);
async function save() {
  saving.value = true;
  try {
    const { accent: accentColor, menu: menuStyle, ...look } = form.look;
    await api("/api/settings", {
      method: "PATCH",
      body: {
        ...look, accentColor, menuStyle, appTitle: form.title, signInText: form.signInText,
        logoId: form.logo?.assetId ?? null, logoDarkId: form.logoDark?.assetId ?? null, tabIconId: form.icon?.assetId ?? null, signInImageId: form.signInImage?.assetId ?? null,
      },
    });
    await Promise.all([refresh(), load(true)]);
    Object.assign(form, toForm(data.value!));
    toast.success("Appearance saved", { description: "Everyone sees it on the next page they open." });
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AppPage title="Appearance" description="How Flawtrail looks for everyone in your organisation. Reports are styled under Report themes, and each person sets their own text size and contrast under Display.">
    <form class="grid items-start gap-x-6 @[54rem]/page:grid-cols-[minmax(0,1fr)_21rem] @[100rem]/page:grid-cols-[minmax(0,1fr)_30rem]" @submit.prevent="save">
      <div class="min-w-0">
        <SettingsSection title="Colours" stacked>
          <LookChoice v-slot="{ value }" v-model="form.look.accent" label="Brand colour" :options="COLORS" help="Used for buttons, links and selected items. Severity and warning colours don't change.">
            <span class="size-5 rounded-full" :style="{ background: value }" />
          </LookChoice>
          <ColorField v-model="form.look.accent" label="Custom" class="max-w-48" />
          <p v-if="adjusted" class="flex items-start gap-1.5 text-xs text-muted" role="status"><Icon name="info" :size="13" class="mt-px shrink-0" />This colour is too light to read as text, so a darker shade of it is used.</p>
          <LookChoice v-slot="{ value }" v-model="form.look.tone" label="Backgrounds and greys" :options="[{ label: 'Cool', value: 'cool' }, { label: 'Neutral', value: 'neutral' }, { label: 'Warm', value: 'warm' }, { label: 'From the brand colour', value: 'tinted' }]">
            <span class="flex size-5 overflow-hidden rounded-full border border-line-strong" :style="colours({ tone: value })"><span class="flex-1 bg-sunken" /><span class="flex-1 bg-muted" /></span>
          </LookChoice>
          <LookChoice v-slot="{ value }" v-model="form.look.menu" label="Sidebar" :options="[{ label: 'Same as the page', value: 'light' }, { label: 'Dark', value: 'dark' }, { label: 'Brand colour', value: 'colour' }]">
            <span class="grid h-5 w-6 grid-cols-[2fr_3fr] overflow-hidden rounded-xs border border-line-strong bg-white"><span class="border-r border-line bg-panel" :style="colours({ menu: value }, 'menu')" /></span>
          </LookChoice>
          <Field label="Default mode" help="For people who haven't chosen light or dark themselves.">
            <Segmented v-model="form.look.colorMode" aria-label="Default mode" class="self-start" :options="[{ label: 'Match device', value: 'system' }, { label: 'Light', value: 'light' }, { label: 'Dark', value: 'dark' }]" />
          </Field>
        </SettingsSection>

        <SettingsSection title="Corners and font" stacked>
          <LookChoice v-slot="{ value }" v-model="form.look.corners" label="Corners" :options="[{ label: 'Sharp', value: 'sharp' }, { label: 'Standard', value: 'standard' }, { label: 'Round', value: 'round' }]">
            <span class="size-4.5 border-t-2 border-l-2 border-current" :style="{ borderTopLeftRadius: `${CORNER_SIZES[value][2]}px` }" />
          </LookChoice>
          <Select v-model="typeface" label="Font" :options="fonts" class="max-w-sm" />
        </SettingsSection>

        <SettingsSection title="Name and logo" stacked>
          <TextField v-model="form.title" label="Product name" :placeholder="appName" :maxlength="APP_TITLE_MAX" class="max-w-sm" help="Shown in browser tabs, and in the sidebar when there is no logo." />
          <div class="grid gap-4 sm:grid-cols-2">
            <ThemeAssetField v-model="form.logo" label="Logo" kind="logo" help="Use a wide SVG, or a PNG with a transparent background." />
            <ThemeAssetField v-model="form.logoDark" label="Logo for dark backgrounds" kind="logo" dark help="Without one, the logo is shown on a white background." />
          </div>
          <ThemeAssetField v-model="form.icon" label="Tab icon" kind="logo" class="sm:max-w-[calc(50%-0.5rem)]" help="A square image that is easy to recognise at a small size." />
        </SettingsSection>

        <SettingsSection title="Sign-in page" description="Anyone who can open the address sees this, even without an account." stacked>
          <ThemeAssetField v-model="form.signInImage" label="Background image" kind="logo" help="Shown behind the sign-in form. At most 5 MB." />
          <TextField v-model="form.signInText" label="Message" class="max-w-3xl" :maxlength="SIGN_IN_TEXT_MAX" placeholder="Trouble signing in? Ask the security team." />
        </SettingsSection>
      </div>

      <div class="min-w-0 @[54rem]/page:sticky @[54rem]/page:top-4">
        <SettingsSection title="Preview" stacked>
          <Segmented v-model="shown" aria-label="What to show" class="self-start" size="xs" :options="[{ label: 'In the app', value: 'app' }, { label: 'Sign-in page', value: 'sign-in' }]" />
          <div class="grid gap-4 sm:grid-cols-2 @[54rem]/page:grid-cols-1">
            <LookPreview v-for="mode in (['light', 'dark'] as const)" :key="mode" :look="form.look" :mode="mode" :title="form.title.trim() || appName" :sign-in-text="form.signInText.trim()" :pictures="pictures" :show-sign-in="shown === 'sign-in'" />
          </div>
        </SettingsSection>
      </div>

      <SaveBar :dirty="dirty" :saving="saving" class="col-span-full">
        <Button variant="ghost" icon="rotate-ccw" :disabled="usual" @click="form.look = { ...USUAL_LOOK }">Reset to default</Button>
      </SaveBar>
    </form>
  </AppPage>
</template>
