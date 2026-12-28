import { flawtrail } from "@flawtrail/plugin-kit/view";
import type { Setup } from "../src/server.ts";
import { busy, button, day, field, make, standing } from "./dom.ts";
import { leaveDraft } from "./draft.ts";
import { transfers } from "./page.ts";

// From nothing to a page that people can report on. The steps stay here
// afterwards too, for looking up what was done and for moving the page.

const SETTINGS = "/settings/plugins/letterbox";
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function step(n: number, title: string, done: string, now: boolean, ...inside: (Node | string | false)[]): HTMLElement {
  const mark = make("span", { className: "mark", textContent: done ? "✓" : String(n), ariaHidden: "true" });
  const head = make("summary", {}, mark, make("span", {}, make("b", { textContent: title }), !!done && make("small", { textContent: done })));
  const box = make("details", { className: `step${done ? " done" : ""}`, open: now }, head, make("div", { className: "inside" }, ...inside));
  return box;
}

export async function drawSetup(root: HTMLElement, stale: () => boolean, reload: () => void): Promise<void> {
  await leaveDraft();
  const s = await flawtrail.call<Setup>("setup");
  if (stale()) return;
  const host = s.address.replace(/^https?:\/\//, "") || "security.example.com";
  const commands = `git clone https://github.com/flawtrail/vdp
cd vdp
echo "ADDRESS=${host}" > .env
echo "OWNER=${s.owner}" >> .env
docker compose up -d --build`;

  const look = button(s.found ? "Check again" : "Look for it", () =>
    busy(look, "Looking…", async () => {
      await flawtrail.call("fetchNow");
      // It is fetched in the background, a moment after this.
      for (let tries = 15; tries && !stale(); tries--) {
        await pause(2000);
        const now = await flawtrail.call<Setup>("setup");
        if (now.found !== s.found || now.error !== s.error || tries === 1) break;
      }
      reload();
    }));

  const name = make("input", { type: "text", maxLength: 120, autocomplete: "organization" });
  const create = button("Make the page", () =>
    busy(create, "One moment…", async () => {
      const company = name.value.trim();
      if (!company) throw new Error("Write the name of the company first.");
      const letters = company.split(/\s+/).map((w) => w.normalize("NFKD").replace(/[^A-Za-z]/g, "")[0] ?? "").join("").toUpperCase().slice(0, 4);
      await flawtrail.call("saveDraft", { name: company, languages: ["en"], "time zone": Intl.DateTimeFormat().resolvedOptions().timeZone, ...(letters.length > 1 && { reference: letters }) });
      flawtrail.go("page");
    }), "primary");

  const at = !s.address ? 2 : !s.found ? 3 : !s.publishedAt ? 4 : 0;
  root.append(
    make("div", { className: "head" }, make("h2", { textContent: "Setup" }), !at && standing("Everything works", "success")),
    make("p", { className: "muted under", textContent: "Letterbox needs a page of your own on the internet: Flawtrail VDP. It is free and open source, and it runs on your own server. It is version 0.1, and nobody outside the project has reviewed its encryption yet." }),
    make(
      "div",
      { className: "card steps" },
      step(1, "Your keys", `Made ${day(s.made)}`, at === 2, make("p", { textContent: "Reports are encrypted in the browser of whoever writes them, and only your key opens them. The page's server never has it." }), make("p", { textContent: "Save a copy of it in the settings of this plugin, and keep it in a password manager. Without a copy, nobody can read the reports if this Flawtrail is lost." }), button("Open the settings", () => flawtrail.open(SETTINGS))),
      step(
        2,
        "Start the page's server",
        s.address ? "Started" : "",
        at === 2,
        make("p", { textContent: "On a server that the internet reaches, with Docker. First point the address at the server in DNS, and write it instead of security.example.com." }),
        make("div", { className: "code" }, make("pre", { textContent: commands, tabIndex: 0 }), button("Copy", () => flawtrail.copy(commands).then(() => flawtrail.toast("Copied.")), "small")),
        make("p", { className: "hint", textContent: "OWNER is your public key. The page only listens to Flawtrail with this key. Nothing here is secret." }),
      ),
      step(3, "Say where it is", s.found ? `Found ${host}, version ${s.version}` : "", at === 2 || at === 3, make("p", { textContent: s.address ? `The address is ${s.address}.` : "Put the address in the settings of this plugin, such as https://security.example.com." }), !!s.error && make("p", { className: "problem", textContent: s.error }), make("div", { className: "buttons start" }, button(s.address ? "Change the address" : "Open the settings", () => flawtrail.open(SETTINGS)), !!s.address && look)),
      step(4, "Make and publish the page", s.publishedAt ? `Published ${day(s.publishedAt)}` : "", at === 4, ...(s.page ? [make("p", { textContent: s.publishedAt ? "People can report on it now." : "Go through each part of it, and publish it when it is as you want it." }), button("Open the page", () => flawtrail.go("page"), at === 4 ? "primary" : "")] : s.found ? [field("Name of the company", name), make("p", { className: "hint", textContent: "You choose colours, texts and what you promise on the next screen. Nothing is published yet." }), create] : [make("p", { textContent: "This comes when the server answers." })])),
    ),
    ...(s.found || s.page ? [make("h2", { className: "later", textContent: "The page as a file" }), make("p", { className: "muted under", textContent: "Everything on the page is in one file, page.yaml. You can bring one that you have, or take yours along." }), transfers(s, reload)] : []),
    make("p", { className: "hint later" }, "Flawtrail asks the page for reports every 5 minutes. The page never contacts Flawtrail, so it needs no opening in your firewall."),
  );
}
