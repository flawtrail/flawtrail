/** Which page this is, for the monitoring: /findings/:id instead of the address somebody opened. */
export default defineNuxtPlugin((nuxtApp) => {
  const event = useRequestEvent();
  const { currentRoute } = useRouter();
  nuxtApp.hook("app:rendered", () => {
    const page = currentRoute.value.matched.at(-1)?.path;
    if (event && page) event.context.page = page.replaceAll("()", "");
  });
});
