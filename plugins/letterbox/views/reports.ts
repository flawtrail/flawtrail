import { flawtrail } from "@flawtrail/plugin-kit/view";
import type { Overview } from "../src/reports.ts";
import { button, make, speak } from "./dom.ts";
import { leaveDraft } from "./draft.ts";
import { drawList } from "./list.ts";
import { drawMessages } from "./messages.ts";
import { drawPage } from "./page.ts";
import { drawReport } from "./report.ts";
import { drawSetup } from "./setup.ts";

// One screen with a few places in it. Where somebody is stands in the address,
// so Back works, and a finding can link to its report.

const main = document.querySelector("main")!;
const tabs = document.getElementById("tabs")!;
const error = document.getElementById("error")!;

const TABS = [["", "Reports"], ["page", "Page"], ["messages", "Announcements"], ["setup", "Setup"]] as const;
const isReport = (at: string) => /^[0-9a-z]{16}$/.test(at);
let manage = false;
let turn = 0;

function drawTabs(at: string): void {
  // The page speaks for the company, so only people who manage plugins have anything there.
  tabs.hidden = !manage || isReport(at);
  tabs.replaceChildren(
    ...TABS.map(([to, label]) => {
      const b = button(label, () => flawtrail.go(to));
      if (to === at.split("/")[0]) b.ariaCurrent = "page";
      return b;
    }),
  );
}

async function show(at: string): Promise<void> {
  const mine = ++turn;
  main.ariaBusy = "true";
  // Drawn aside, and shown when it is whole: what somebody left behind stays until then.
  const root = make("div", { id: "screen" });
  const stale = () => mine !== turn;
  const reload = () => void show(at);
  try {
    if (!isReport(at) && !TABS.some(([to]) => to === at.split("/")[0])) at = "";
    const [where] = at.split("/");
    if (!at.startsWith("page") && at !== "messages") await leaveDraft();
    if (isReport(at)) await drawReport(root, at, stale);
    else {
      const seen = await flawtrail.call<Overview>("overview");
      manage = seen.manage;
      // Without an address there is nothing to see yet, but for how to get one.
      if (!seen.address) at = "setup";
      if (at === "setup") manage ? await drawSetup(root, stale, reload) : root.append(make("p", { className: "none-here", textContent: "Somebody who manages plugins has to set Letterbox up first." }));
      else if (manage && where === "page") await drawPage(root, stale, reload);
      else if (manage && where === "messages") await drawMessages(root, stale, reload);
      else drawList(root, seen, stale, reload);
    }
    if (stale()) return;
    error.hidden = true;
    const before = document.getElementById("screen")!;
    before.replaceWith(root);
    drawTabs(at);
  } catch (e) {
    if (stale()) return;
    error.replaceChildren(`${(e as Error).message} `, button("Try again", () => show(at), "small"), " ", isReport(at) ? button("All reports", () => flawtrail.go(""), "small") : "");
    error.hidden = false;
    document.getElementById("screen")!.replaceChildren();
  }
  main.ariaBusy = "false";
}

void flawtrail.ready.then(({ at, language }) => {
  speak(language);
  flawtrail.onGo((to) => (scrollTo(0, 0), void show(to)));
  void show(at);
});
