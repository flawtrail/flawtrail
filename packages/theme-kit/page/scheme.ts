import { computed, ref } from "vue";

// Light or dark, as the computer has it until somebody chooses. An editor that shows this page
// says it with #dark or #light at the end of the address, and then there is nothing to choose.

const KEY = "flawtrail-theme-kit-scheme";
const system = matchMedia("(prefers-color-scheme: dark)");
const systemDark = ref(system.matches);
const chosen = ref<string | null>(null);
try {
  chosen.value = localStorage.getItem(KEY);
} catch {
  // Then it isn't remembered.
}

const told = ref<string | null>(null);
// Links in a report change the end of the address as well.
const listen = () => (told.value = /^#(dark|light)\b/.exec(location.hash)?.[1] ?? told.value);
listen();

export const canChoose = computed(() => !told.value);
export const dark = computed(() => {
  const said = told.value ?? chosen.value;
  return said ? said === "dark" : systemDark.value;
});
const show = () => document.documentElement.classList.toggle("dark", dark.value);
export function startScheme() {
  system.addEventListener("change", (e) => ((systemDark.value = e.matches), show()));
  addEventListener("hashchange", () => (listen(), show()));
  show();
}
export function toggleScheme() {
  chosen.value = dark.value ? "light" : "dark";
  try {
    localStorage.setItem(KEY, chosen.value);
  } catch {
    // As above.
  }
  show();
}
