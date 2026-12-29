/** The files of a theme that the kit has a schema for, by its name. */
export const SCHEMAS = { theme: "theme.json", settings: "settings.json", component: "components/*.json" };
export const hasSchema = (file = ""): boolean => /^(?:theme|settings|components\/[^/]+)\.json$/.test(file);

const OURS = "https://raw.githubusercontent.com/flawtrail/flawtrail/main/packages/theme-kit/schemas/";

/** Whether a file says itself where its schema is, and VS Code gets it from there. Then it needs none from us, or everything would be there twice. */
export function namesItsSchema(text: string, download: { get: <T>(key: string) => T | undefined }): boolean {
  const [, address] = /^\s*\{\s*"\$schema"\s*:\s*"([^"]+)"/.exec(text) ?? [];
  if (!address) return false;
  if (!/^https?:/.test(address)) return true;
  if (download.get<boolean>("enable") === false) return false;
  // VS Code trusts the addresses that an extension names, and package.json names these. They match no file there, only the line in it.
  if (address.startsWith(OURS)) return true;
  // Before there was such a list, VS Code got them from everywhere.
  const trusted = download.get<Record<string, boolean>>("trustedDomains");
  return !trusted || Object.entries(trusted).some(([from, yes]) => yes && (from === "*" || address.startsWith(from)));
}

/** The schema that an address names: ours, or the one that `flawtrail-theme init` writes in a file. Those are the same. */
export const schemaAt = (address: string): string | undefined => Object.keys(SCHEMAS).find((name) => new RegExp(`/${name}(?:\\.schema\\.json)?$`).test(address));
