import { z } from "zod";
import { ACCENT_RE, APP_TITLE_MAX, COLOR_MODES, CORNER_STYLES, DEFAULT_ACCENT, MENU_STYLES, SIGN_IN_TEXT_MAX, TONES, TYPEFACES } from "@flawtrail/core";
import { and, count, type Row } from "@flawtrail/db";

// Settings → Appearance. Everyone gets these, signed in or not (api/brand), so
// they are choices, short plain text and pictures uploaded as a logo.

const picture = z.string().max(64).nullable().optional();
const line = (max: number) => z.string().trim().max(max).regex(/^[^\p{Cc}]*$/u, "Use one line of plain text.").optional();

export const appearanceBody = {
  appTitle: line(APP_TITLE_MAX),
  accentColor: z.union([z.literal(""), z.string().toLowerCase().regex(ACCENT_RE, "Use a colour like #1f5a6e.")]).transform((c) => (c === DEFAULT_ACCENT ? "" : c)).optional(),
  tone: z.enum(TONES).optional(),
  menuStyle: z.enum(MENU_STYLES).optional(),
  corners: z.enum(CORNER_STYLES).optional(),
  typeface: z.enum(["", ...TYPEFACES]).optional(),
  colorMode: z.enum(COLOR_MODES).optional(),
  signInText: line(SIGN_IN_TEXT_MAX),
  logoId: picture,
  logoDarkId: picture,
  tabIconId: picture,
  signInImageId: picture,
};
const PICTURES = ["logoId", "logoDarkId", "tabIconId", "signInImageId"] as const;

/** Anyone can load these, also before they sign in, so each has to be a logo. */
export async function checkPictures(b: Partial<Record<(typeof PICTURES)[number], string | null>>): Promise<void> {
  const ids = new Set(PICTURES.map((k) => b[k]).filter((id) => typeof id === "string"));
  if (ids.size && (await count(db.Asset.where((a) => and(a.id.in([...ids]), a.kind.eq("logo"))))) < ids.size) throw createError({ statusCode: 400, statusMessage: "Upload the picture again." });
}

export const appearanceSettings = (o: Row<"OrgSettings">) => ({
  appTitle: o.appTitle,
  accentColor: o.accentColor,
  tone: o.tone,
  menuStyle: o.menuStyle,
  corners: o.corners,
  typeface: o.typeface,
  colorMode: o.colorMode,
  signInText: o.signInText,
  logoId: o.logoId,
  logoDarkId: o.logoDarkId,
  tabIconId: o.tabIconId,
  signInImageId: o.signInImageId,
});
