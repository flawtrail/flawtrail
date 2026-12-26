// Header / footer / cover token interpolation: "{page} / {pages}",
// "{title}", "{field:client}" … Unknown tokens render as empty text.

export interface ChromeContext {
  title: string;
  subtitle: string;
  company: string;
  date: string;
  version: string;
  reference: string;
  author: string;
  customer: string;
  label: string;
  page?: number | string;
  pages?: number | string;
  fields?: Record<string, string>;
}

export const CHROME_TOKENS: { token: string; description: string }[] = [
  { token: "{title}", description: "Document title" },
  { token: "{subtitle}", description: "Subtitle" },
  { token: "{company}", description: "Company name from the theme" },
  { token: "{page}", description: "Current page number" },
  { token: "{pages}", description: "Total number of pages" },
  { token: "{date}", description: "Document date" },
  { token: "{version}", description: "Version label" },
  { token: "{reference}", description: "Document reference" },
  { token: "{author}", description: "Author" },
  { token: "{customer}", description: "The customer it is made for" },
  { token: "{label}", description: "Classification label" },
  { token: "{field:key}", description: "A custom field value" },
];

export function interpolateChrome(template: string, ctx: ChromeContext): string {
  return String(template ?? "").replace(/\{([a-z]+)(?::([a-z0-9_]+))?\}/gi, (_m, name: string, arg?: string) => {
    const key = name.toLowerCase();
    if (key === "field") return arg ? (ctx.fields?.[arg] ?? "") : "";
    const v = (ctx as unknown as Record<string, unknown>)[key];
    return v === undefined || v === null ? "" : String(v);
  });
}
