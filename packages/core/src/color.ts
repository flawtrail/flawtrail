// Colours as people write and paste them, and how well text reads on one.

import { contrast } from "@flawtrail/design";

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(%|deg)?$/;
const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
const two = (v: number) => Math.round(clamp(v, 255)).toString(16).padStart(2, "0");

/**
 * What somebody typed or pasted, as it is stored: #rrggbb, or #rrggbbaa for one that
 * lets something through. Reads #5b3fd6, 5b3fd6, #53d, rgb(91 63 214), rgb(91, 63, 214),
 * 91, 63, 214 and hsl(251 65% 54%). Null when it is none of these.
 */
export function readColor(text: string): string | null {
  const s = text.trim().replace(/;$/, "").toLowerCase();
  const digits = /^#?([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.exec(s)?.[1];
  if (digits) {
    const all = digits.length < 6 ? digits.replace(/./g, "$&$&") : digits;
    return `#${all.slice(0, 6)}${all.slice(6).replace("ff", "")}`;
  }

  // Without a name around them, three numbers are red, green and blue.
  const [, name, inside] = /^(rgb|hsl)a?\(([^()]+)\)$/.exec(s) ?? ["", "rgb", s];
  const parts = inside!.trim().split(/\s*[,/]\s*|\s+/);
  if (parts.length < 3 || parts.length > 4 || !parts.every((p) => NUMBER.test(p))) return null;
  /** A share is written as 50% or, where `full` is 1, as 0.5. */
  const share = (p: string, full: number) => (p.endsWith("%") ? (Number.parseFloat(p) / 100) * full : Number.parseFloat(p));
  const clear = parts[3] ? two(share(parts[3], 1) * 255).replace("ff", "") : "";
  if (name === "rgb") return `#${parts.slice(0, 3).map((p) => two(share(p, 255))).join("")}${clear}`;

  const hue = Number.parseFloat(parts[0]!);
  const [strength, light] = parts.slice(1, 3).map((p) => clamp(Number.parseFloat(p), 100) / 100) as [number, number];
  const reach = strength * Math.min(light, 1 - light);
  const part = (n: number) => {
    const k = (((n + hue / 30) % 12) + 12) % 12;
    return two((light - reach * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255);
  };
  return `#${part(0)}${part(8)}${part(4)}${clear}`;
}

/** White or this dark one, whichever reads best on the colour. */
export const inkOn = (color: string, dark = "#000000") => (contrast("#ffffff", color) >= contrast(dark, color) ? "#ffffff" : dark);

/** What a contrast is enough for (WCAG 2.2, AA): any text, only large text, or none. */
export const enoughFor = (ratio: number): "text" | "large" | "none" => (ratio >= 4.5 ? "text" : ratio >= 3 ? "large" : "none");
