// Marks the page once Vue has taken over the server-rendered HTML, so
// end-to-end tests can wait until the controls actually respond.
export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.hook("app:suspense:resolve", () => document.documentElement.setAttribute("data-hydrated", ""));
});
