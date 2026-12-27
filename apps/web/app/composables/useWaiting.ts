/** What waits for this person, and where they were last: the numbers and links in the menu. */
export function useWaiting() {
  const counts = useState("home-counts", () => ({ triage: 0, review: 0, changes: 0, retests: 0, mine: 0, overdue: 0, expiring: 0, inbox: 0, requests: 0, asks: 0, askedBack: 0 }));
  const recent = useState<{ id: string; code: string; title: string; status: string }[]>("recent-engagements", () => []);
  async function load() {
    const headers = import.meta.server ? useRequestHeaders(["cookie"]) : undefined;
    const r = await $fetch<{ counts: typeof counts.value; recent: typeof recent.value }>("/api/home", { query: { counts: 1 }, headers }).catch(() => null);
    if (!r) return;
    counts.value = r.counts;
    recent.value = r.recent;
  }
  return { counts, recent, load };
}
