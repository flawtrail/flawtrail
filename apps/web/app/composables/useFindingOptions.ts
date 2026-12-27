/** The findings of the engagement as choices, for something that can be about one of them. */
export async function useFindingOptions() {
  const { engagement: e } = useEngagement();
  const { data } = await useFetch<{ items: { id: string; ref: string | null; title: string; state: string | null }[] }>(() => `/api/engagements/${e.value.id}/findings`, {
    key: `engagement-journal-findings-${e.value.id}`,
    default: () => ({ items: [] }),
    lazy: true,
    server: false,
    immediate: e.value.access.canWrite,
  });
  return computed(() => [
    { value: "none", label: "Not about one finding" },
    ...data.value.items.filter((f) => f.state !== "dismissed").map((f) => ({ value: f.id, label: f.ref ? `${f.ref}  ${f.title}` : f.title })),
  ]);
}
