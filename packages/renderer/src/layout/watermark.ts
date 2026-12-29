import { docLabel } from "@flawtrail/core";
import type { RenderContext } from "../context";

/** The watermark every page carries, or null when there is none. */
export function watermarkText(ctx: RenderContext): string | null {
  const w = ctx.tokens.watermark;
  if (!w.enabled || !w.text.trim()) return null;
  if (w.mode === "drafts" && ctx.meta.status === "final") return null;
  // "DRAFT" is in the language of the report, until a theme says something else.
  return w.text === docLabel("watermark", "en") ? ctx.t("watermark") : w.text;
}
