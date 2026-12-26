import { flawtrail } from "@flawtrail/plugin-kit/view";
import { asText, hashcatText, identify, type Identified } from "../../src/hashes.ts";
import { $, make, say } from "./dom.ts";

function card({ hash, types, hint }: Identified): HTMLElement {
  const box = make("div", { className: "card" }, make("code", { className: "cut", textContent: hash.slice(0, 300), title: hash.slice(0, 300) }));
  if (types.length) {
    const head = make("tr", {}, ...["Type", "hashcat -m", "John"].map((textContent) => make("th", { textContent, scope: "col" })));
    const rows = types.map((t) => make("tr", {}, make("td", { textContent: t.name }), make("td", { textContent: hashcatText(t) }), make("td", { textContent: t.john ?? "–" })));
    box.append(make("table", {}, make("thead", {}, head), make("tbody", {}, ...rows)));
  }
  if (hint) box.append(make("p", { className: "muted", textContent: hint }));
  return box;
}

export function hashes(): void {
  let found: Identified[] = [];
  $("hashes-input").addEventListener("input", () => {
    const { left, ...result } = identify($<HTMLTextAreaElement>("hashes-input").value);
    found = result.found;
    $("hashes-result").replaceChildren(...found.map(card));
    $("hashes-copy").hidden = !found.length;
    const [first] = found;
    const one = first?.types.length ? `${first.types.length > 1 ? "Most likely " : ""}${first.types[0]!.name}.` : "Nothing fits.";
    say("hashes-status", !found.length ? "" : `${found.length === 1 ? one : `${found.length} results.`}${left ? ` ${left} more lines were left out.` : ""}`);
  });
  $("hashes-copy").addEventListener("click", () => void flawtrail.copy(asText(found)));
}
