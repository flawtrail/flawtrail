import { lookCss } from "@flawtrail/core";

/** What every page has in its head, also the one that says that something went wrong: how the organisation and this person want Flawtrail to look. */
export function usePageHead() {
  const { brand, look, title, icon } = useBrand();
  const { me } = useMe();
  const singleKeys = useSingleKeys();
  // A report on its way to paper looks the same for everyone, everywhere.
  const route = useRoute();
  const app = computed(() => !route.path.startsWith("/print/"));
  const unlessUsual = (v: string | undefined, usual: string) => (app.value && v !== usual ? v : undefined);
  const display = computed(() => me.value?.display);
  useHead({
    titleTemplate: (t) => (t ? `${t} · ${title.value}` : title.value),
    htmlAttrs: {
      "data-text-size": () => unlessUsual(display.value?.textSize, "standard"),
      "data-density": () => unlessUsual(display.value?.density, "comfortable"),
      "data-contrast": () => unlessUsual(display.value?.contrast, "standard"),
      // For keyTaken.
      "data-single-keys": () => (singleKeys.value ? undefined : "off"),
    },
    link: () => [{ key: "icon", rel: "icon", type: brand.value.icon ? undefined : "image/svg+xml", href: icon.value }],
    style: () => (app.value ? [{ key: "look", innerHTML: lookCss(look.value) }] : []),
    script: () => (app.value ? [{ key: "start-mode", tagPriority: "critical", innerHTML: startModeScript(look.value.colorMode) }] : []),
  });
  return { app, look };
}
