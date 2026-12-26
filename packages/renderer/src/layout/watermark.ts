import type { RenderContext } from "../context";

/** The watermark every page carries, or null when there is none. */
export function watermarkText(ctx: RenderContext): string | null {
  const w = ctx.tokens.watermark;
  if (!w.enabled || !w.text.trim()) return null;
  if (w.mode === "drafts" && ctx.meta.status === "final") return null;
  return w.text;
}
