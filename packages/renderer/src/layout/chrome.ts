import { interpolateChrome, type ChromeContext } from "@flawtrail/core";
import type { RenderContext } from "../context";
import type { PageInfo } from "./paginate";

/** What {title}, {page} … stand for on a page. */
export function chromeContext(ctx: RenderContext, info: PageInfo | null): ChromeContext {
  const m = ctx.meta;
  const fields: Record<string, string> = {};
  for (const d of ctx.fieldDefs) fields[d.key] = ctx.field(d.key);
  return {
    title: m.title,
    subtitle: m.subtitle,
    company: ctx.tokens.identity.companyName,
    date: m.date ? ctx.date(m.date) : "",
    version: m.versionLabel,
    reference: m.reference,
    author: m.author,
    customer: m.customer,
    label: ctx.tokens.labels.find((l) => l.key === m.label)?.name ?? "",
    page: info?.number ?? "",
    pages: info?.total ?? "",
    fields,
  };
}

/** The built-in header or footer. */
export function chromeBar(doc: Document, ctx: RenderContext, info: PageInfo, part: "header" | "footer"): HTMLElement | null {
  const cfg = ctx.tokens[part];
  if (!cfg.enabled) return null;
  const cc = chromeContext(ctx, info);
  const bar = doc.createElement("div");
  bar.className = `sk-chrome sk-page-${part}`;
  bar.dataset.divider = String(cfg.divider);
  for (const slot of ["left", "center", "right"] as const) {
    const cell = doc.createElement("div");
    cell.className = `sk-chrome-${slot}`;
    if (slot === "left" && cfg.showLogo && ctx.tokens.identity.logo?.assetId) {
      const img = doc.createElement("img");
      img.className = "sk-chrome-logo";
      img.src = ctx.assetUrl(ctx.tokens.identity.logo.assetId);
      img.alt = "";
      cell.append(img);
    }
    const text = interpolateChrome(cfg[slot], cc).trim();
    if (text) cell.append(doc.createTextNode(cell.childNodes.length ? ` ${text}` : text));
    bar.append(cell);
  }
  return bar;
}
