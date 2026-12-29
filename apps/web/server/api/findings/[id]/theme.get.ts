import { DEFAULT_THEME_TOKENS, parseThemeTokens, themeComponents, type ThemeTokens } from "@flawtrail/core";

/** On its own page a finding has the look of the app, so only what the components need comes along. */
function forComponents(theme: ThemeTokens): ThemeTokens | null {
  if (!theme.code || !themeComponents(theme.code).length) return null;
  const { identity, colors, severity, settings, code } = theme;
  return { ...DEFAULT_THEME_TOKENS, identity, colors, severity, settings, code: { ...code, styles: "" } };
}

// The components that the theme of its report brings into the text of a finding. Whoever sees
// only what was released gets those of the last delivery.
export default defineEventHandler(async (event) => {
  const { view, engagement } = await requireFinding(event, param(event));
  if (view === "full") {
    const { name, tokens } = await themeTokensFor(engagement.engagement);
    return { name, tokens: forComponents(tokens) };
  }
  const last = await db.ReportVersion.where({ engagementId: engagement.engagement.id }).orderBy((v) => v.number.desc()).select("number").include("themeVersion", (v) => v.select("tokens")).first();
  return { name: "", tokens: last?.themeVersion ? forComponents(parseThemeTokens(last.themeVersion.tokens)) : null };
});
