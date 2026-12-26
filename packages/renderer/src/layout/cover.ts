import type { RenderContext } from "../context";

/** What the cover shows, worked out once for the built-in cover and for theme templates. */
export function coverView(ctx: RenderContext) {
  const t = ctx.tokens;
  const c = t.cover;
  const m = ctx.meta;
  const inverse = c.useInverseLogo || c.layout === "fullBleed";
  const logoId = (inverse ? t.identity.logoInverse?.assetId : null) ?? t.identity.logo?.assetId ?? null;
  const label = t.labels.find((l) => l.key === m.label) ?? null;
  const rows: { label: string; value: string; chip: boolean }[] = [];
  const row = (on: boolean, l: string, value: string, chip = false) => {
    if (on && value) rows.push({ label: l, value, chip });
  };
  row(c.showDate, ctx.t("date"), m.date ? ctx.date(m.date) : "");
  row(c.showVersion, ctx.t("version"), m.versionLabel);
  row(c.showCustomer, ctx.t("preparedFor"), m.customer);
  row(c.showAuthor, ctx.t("preparedBy"), m.author);
  row(c.showReference, ctx.t("reference"), m.reference);
  for (const key of c.fields) {
    const def = ctx.fieldDefs.find((d) => d.key === key);
    row(!!def, def?.label ?? "", ctx.field(key));
  }
  row(c.showLabel, ctx.t("classification"), label?.name ?? "", true);
  return {
    layout: c.layout,
    logo: logoId ? ctx.assetUrl(logoId) : null,
    image: c.image?.assetId ? ctx.assetUrl(c.image.assetId) : null,
    label: label ? { name: label.name, color: label.color, background: label.background } : null,
    rows,
  };
}
