// Everything requires a signed-in user, except the sign-in page, a report by link
// (which asks for the link's own password) and the print route with a print token.

/** pages/shared.vue, however the address is written. */
const isSharedPage = (path: string) => /^\/shared\/?$/i.test(path);
/** The pages between giving a password and being signed in. */
const UNFINISHED = { password: "/new-password", code: "/second-step", setup: "/second-step/setup" };

export default defineNuxtRouteMiddleware(async (to) => {
  if (to.path === "/login" || isSharedPage(to.path) || (to.path.startsWith("/print/") && to.query.pt)) return;
  const { me, refresh } = useMe();
  if (!me.value) await refresh();
  // Halfway through signing in, only the page for what is left opens.
  const left = me.value?.newPassword ? UNFINISHED.password : me.value?.secondStep && UNFINISHED[me.value.secondStep];
  if (left && to.path === left) return;
  const between = Object.values(UNFINISHED).includes(to.path);
  const next = between ? safePath(to.query.next) : to.fullPath;
  if (left) return navigateTo(`${left}${next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`);
  if (between && me.value?.user) return navigateTo(next);
  if (!me.value?.user) return navigateTo(`/login${next !== "/" ? `?next=${encodeURIComponent(next)}` : ""}`);
});
