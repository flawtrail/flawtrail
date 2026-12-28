import { make } from "./dom.ts";

// What people write in reports, drawn from text to elements. Only the parts of
// Markdown that they use, and nothing that loads or leads anywhere.

function inline(text: string): (Node | string)[] {
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/).map((part) => (part.length > 2 && part.startsWith("`") ? make("code", { textContent: part.slice(1, -1) }) : part.length > 4 && part.startsWith("**") ? make("strong", { textContent: part.slice(2, -2) }) : part));
}
const lines = (text: string) => text.split("\n").flatMap((l, i) => [...(i ? [make("br")] : []), ...inline(l)]);

function block(text: string): HTMLElement {
  const all = text.split("\n");
  const item = /^\s*(?:[-*]|(\d+)[.)])\s+/;
  if (all.every((l) => item.test(l) || /^\s{2,}\S/.test(l)) && item.test(all[0]!)) {
    const items: string[] = [];
    for (const l of all) item.test(l) ? items.push(l.replace(item, "")) : (items[items.length - 1] += `\n${l.trim()}`);
    const first = item.exec(all[0]!)![1];
    const list = make(first ? "ol" : "ul", {}, ...items.map((i) => make("li", {}, ...lines(i))));
    if (first) (list as HTMLOListElement).start = Number(first);
    return list;
  }
  // Strangers write this. Each pattern here has one way to match, so nothing takes longer than the text is long.
  const heading = /^#{1,6}[ \t]+(\S.*)$/.exec(text);
  return heading ? make("p", { className: "heading" }, ...inline(heading[1]!)) : make("p", {}, ...lines(text));
}

export function markdown(text: string): HTMLDivElement {
  const out = make("div", { className: "said" });
  // Code between fences comes as every second part. A fence that is never closed goes on to the end.
  text.split(/^```[^\n]*\n?/m).forEach((part, i) => {
    if (i % 2) out.append(make("pre", { textContent: part.replace(/\n$/, ""), tabIndex: 0 }));
    else for (const p of part.split(/\n\s*\n/)) if (p.trim()) out.append(block(p.replace(/^\n+/, "").trimEnd()));
  });
  return out;
}
