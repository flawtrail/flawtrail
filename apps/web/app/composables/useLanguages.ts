interface Languages {
  languages: { code: string; name: string; app: number; reports: number }[];
  /** How much has to be translated before a language is offered. */
  offeredFrom: { app: number; reports: number };
  /** Pages that are in English for everybody, because their texts can't be translated yet. */
  pagesInEnglish: number;
}

/** The languages people choose from: for reports, or for Flawtrail itself. Those that aren't far enough are there too, and say how far they are. */
export async function useLanguages() {
  const { data } = await useFetch<Languages>("/api/languages", { key: "languages" });
  /** `now` is what it is in already, which stays possible. */
  const options = (what: "reports" | "app", now?: string | null) =>
    (data.value?.languages ?? []).map((l) => {
      const ready = l[what] >= data.value!.offeredFrom[what];
      return { value: l.code, label: l.name, disabled: !ready && l.code !== now, description: l[what] < 100 ? $t("app.languages.share", { percent: l[what] }) : undefined };
    });
  return { languages: data, options };
}
