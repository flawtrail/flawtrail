import { lookOf } from "@flawtrail/core";

export interface Brand {
  name: string;
  /** What the app is called here, or "" for the product's own name. */
  title: string;
  /** "#1f5a6e", or "" for the usual colour. */
  accent: string;
  tone: string;
  menu: string;
  corners: string;
  typeface: string;
  /** What people see until they choose light or dark themselves. */
  colorMode: string;
  logo: string | null;
  logoDark: string | null;
  icon: string | null;
  signInImage: string | null;
  signInText: string;
}
const USUAL: Brand = { name: "", title: "", accent: "", tone: "", menu: "", corners: "", typeface: "", colorMode: "", logo: null, logoDark: null, icon: null, signInImage: null, signInText: "" };

/** How the organisation made the app look. Everyone gets it, signed in or not. */
export function useBrand() {
  const { appName } = useRuntimeConfig().public;
  const brand = useState<Brand>("brand", () => USUAL);
  const loaded = useState("brand-loaded", () => false);
  const look = computed(() => lookOf(brand.value));
  const title = computed(() => brand.value.title || appName);
  const icon = computed(() => (brand.value.icon ? logoUrl(brand.value.icon) : "/favicon.svg"));
  async function load(force = false) {
    if (loaded.value && !force) return;
    // Without it the app looks as usual, which is no reason to show an error.
    const b = await $fetch<Brand>("/api/brand").catch(() => null);
    if (b) brand.value = b;
    loaded.value = true;
  }
  return { brand, look, title, icon, load };
}

export const logoUrl = (id: string) => `/api/brand/logo?v=${encodeURIComponent(id)}`;
