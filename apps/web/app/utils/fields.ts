import type { FieldType } from "@flawtrail/core";

export const FIELD_TYPE_LABEL: Record<FieldType, string> = { text: "Text", number: "Number", date: "Date", select: "Choice", boolean: "Yes / no", url: "Link" };

/** A key made from a label: "Etasje / floor" is etasje_floor. */
export function fieldKey(label: string): string {
  return label.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/æ/g, "ae").replace(/ø/g, "o").replace(/å/g, "a").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^(\d)/, "f_$1").slice(0, 40);
}
