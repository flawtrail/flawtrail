/**
 * What went wrong with a form on the way in (server/utils/sign-in-form.ts). It
 * comes in a cookie and not in the address: anybody can make a link to the
 * sign-in page, and what stands there looks like it comes from Flawtrail.
 */
export function useSaid() {
  const said = useState("said", () => {
    const cookie = useCookie<unknown>("flawtrail-said", { path: "/" });
    const text = cookie.value ? String(cookie.value) : "";
    if (text) cookie.value = null;
    return text;
  });
  const error = ref(said.value);
  // Once: a page that is opened later says nothing about it.
  onMounted(() => (said.value = ""));
  return error;
}
