import { provideSSRWidth } from "@vueuse/core";

// Media queries (wide layout, sidebar) can't run on the server. The browser
// remembers its last viewport width in a cookie; the server renders for that
// width and the browser hydrates with the same answer before switching to
// the real media queries, so the layout doesn't jump or mismatch. The answer
// comes with the page: another page can change the cookie while this one loads.
const DEFAULT_WIDTH = 1440;

export default defineNuxtPlugin((nuxtApp) => {
  const width = useCookie<number | null>("sk-vw", { maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  const drawnFor = useState("sk-width", () => Number(width.value) || DEFAULT_WIDTH);
  provideSSRWidth(drawnFor.value, nuxtApp.vueApp);
  if (import.meta.server) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const remember = () => (width.value = window.innerWidth);
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(remember, 300);
  };
  nuxtApp.hook("app:mounted", () => {
    // At once: somebody may open the next page before a moment has passed.
    remember();
    window.addEventListener("resize", later, { passive: true });
  });
});
