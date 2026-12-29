import { toast } from "@flawtrail/ui";

// What a page does when a request of its own fails. useFetch empties what it has then, so
// without this the page would be blank, or say that there is nothing.

interface Failure {
  statusCode?: number;
  statusMessage?: string;
  data?: unknown;
}
interface Loaded {
  data: Ref<unknown>;
  error: Ref<Failure | undefined>;
  refresh: (...args: never[]) => Promise<void>;
}

/** Asking again gives the same answer: not signed in, not allowed, or not there. */
const isFinal = (e: Failure) => [401, 403, 404].includes(e.statusCode ?? 0);
/** The error page, with "Try again" when that can help. */
export const pageError = (e: Failure) => createError({ statusCode: e.statusCode ?? 500, statusMessage: e.statusMessage, data: e.data, fatal: true });

/** What is on the page wasn't loaded again. One message, however many requests fail together. */
export function sayStale(e: Failure) {
  if (e.statusCode === 401) return void signInAgain();
  toast.error(isFinal(e) ? errorMessage(e) : $t("app.error.stale.title"), { id: "stale", description: $t("app.error.stale.text") });
}

/** What was loaded, which stays for as long as `stays` says so when a request fails. */
function hold<T extends Loaded>(found: T, stays: (e: Failure, refreshing: boolean) => boolean): T {
  const shown = shallowRef(found.data.value);
  const failed = shallowRef(found.error.value);
  let refreshing = 0;
  let said = false;
  watch(
    [found.data, found.error],
    ([data, e]) => {
      if (e && stays(e, refreshing > 0 && !failed.value)) {
        if (!said) sayStale(e);
        said = true;
        return;
      }
      shown.value = data;
      failed.value = e;
      if (e?.statusCode === 401) void signInAgain();
      if (!e) said = false;
    },
    { flush: "sync" },
  );
  async function refresh() {
    refreshing++;
    try {
      await found.refresh();
    } finally {
      refreshing--;
    }
  }
  return { ...found, data: computed({ get: () => shown.value, set: (v) => (found.data.value = v) }), error: failed, refresh };
}

/**
 * For what a page says itself that it couldn't load, with LoadFailed: `const { data, error, refresh } =
 * canFail(await useFetch(…))`. After a failed refresh what is there stays, and there is no `error`.
 * After a search or a filter that failed there is one: what is there isn't what was asked for.
 */
export function canFail<T extends Loaded>(found: T): T {
  if (found.error.value && isFinal(found.error.value)) throw pageError(found.error.value);
  return hold(found, (_, refreshing) => refreshing);
}

/**
 * For what a page can't do without: `const { data, refresh } = mustLoad(await useFetch(…))`. The error page
 * says that it couldn't be loaded. Once it is there it stays, unless the page is about something else by then.
 */
export function mustLoad<T extends Loaded>(found: T): T {
  if (found.error.value) throw pageError(found.error.value);
  const route = useRoute();
  let about = route.path;
  watch(found.data, () => !found.error.value && (about = route.path), { flush: "sync" });
  return hold(found, (e) => {
    if (route.path !== about) showError(pageError(e));
    return true;
  });
}
