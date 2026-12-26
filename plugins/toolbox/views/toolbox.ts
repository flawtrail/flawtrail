import { decoder } from "./parts/decoder.ts";
import { hashes } from "./parts/hashes.ts";
import { jwtReader } from "./parts/jwt.ts";
import { $ } from "./parts/dom.ts";

// Three tools behind tabs. What they know is in ../src, without a page.

const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];

function open(tab: HTMLButtonElement): void {
  for (const t of tabs) {
    t.ariaSelected = String(t === tab);
    // Tab goes to the open one only, the arrows go between them.
    t.tabIndex = t === tab ? 0 : -1;
    $(t.getAttribute("aria-controls")!).hidden = t !== tab;
  }
}

tabs.forEach((tab, i) => {
  tab.addEventListener("click", () => open(tab));
  tab.addEventListener("keydown", (e) => {
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: -1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = tabs.at(to % tabs.length)!;
    open(next);
    next.focus();
  });
});

hashes();
decoder();
jwtReader();
