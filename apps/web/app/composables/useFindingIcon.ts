import { findingDot } from "@flawtrail/core";

const ICONS = { found: "/favicon.svg", fixing: "/favicon-fixing.svg", fixed: "/favicon-fixed.svg" };

/** On the page of one finding, the dot in the tab's icon shows how far it has come. An organisation's own icon stays as it is. */
export function useFindingIcon(status: () => string | null | undefined) {
  const { brand } = useBrand();
  useHead({ link: () => (brand.value.icon ? [] : [{ key: "icon", rel: "icon", type: "image/svg+xml", href: ICONS[findingDot(status() ?? "")] }]) });
}
