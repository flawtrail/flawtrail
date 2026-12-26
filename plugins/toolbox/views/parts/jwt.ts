import { fromBase64, fromText } from "../../src/bytes.ts";
import { checkSecret, hasSecret, readJwt, times, warnings, type Jwt } from "../../src/jwt.ts";
import { $, copyButton, make, output, say } from "./dom.ts";

const TONES = { Problem: "error", Check: "warning", Note: "muted" };

let jwt: Jwt | null = null;
let run = 0;

const card = (title: string, ...children: Node[]) => make("div", { className: "card" }, make("h2", { textContent: title }), ...children);
const json = (title: string, what: string, text: string) => make("div", { className: "card" }, make("div", { className: "head" }, make("h2", { textContent: title }), copyButton(what, () => text)), ...output(text));

function show(): void {
  const text = $<HTMLTextAreaElement>("jwt-input").value;
  jwt = null;
  let problem = "";
  try {
    if (text.trim()) jwt = readJwt(text);
  } catch (e) {
    problem = (e as Error).message;
  }
  // Browsers only calculate signatures on pages that came over https.
  const checkable = !!globalThis.crypto?.subtle;
  $("jwt-check").hidden = !jwt || !hasSecret(jwt) || !checkable;
  if (!jwt) {
    $("jwt-result").replaceChildren();
    return say("jwt-status", problem, "error");
  }

  const found = warnings(jwt);
  const dates = times(jwt, Date.now() / 1000);
  $("jwt-result").replaceChildren(
    ...(found.length ? [card("What to look at", make("ul", {}, ...found.map((w) => make("li", {}, make("strong", { className: TONES[w.level], textContent: `${w.level}: ` }), w.text))))] : []),
    ...(dates.length ? [card("Times", make("table", {}, make("tbody", {}, ...dates.map((t) => make("tr", {}, make("th", { textContent: t.label, scope: "row" }), make("td", { textContent: t.value, className: t.tone ?? "" }))))))] : []),
    json("Header", "the header", jwt.headerText),
    ...(jwt.encrypted ? [] : [json("Payload", "the payload", jwt.payloadText)]),
    ...(hasSecret(jwt) && !checkable ? [make("p", { className: "muted", textContent: "The signature can't be checked here. Browsers only do that when Flawtrail is opened over https." })] : []),
  );
  say("jwt-status", found.some((w) => w.level === "Problem") ? "There is a problem with this token." : `This is a JWT${found.length ? `, with ${found.length === 1 ? "one thing" : `${found.length} things`} to look at` : ""}.`);
  void check();
}

async function check(): Promise<void> {
  const mine = ++run;
  const secret = $<HTMLInputElement>("jwt-secret").value;
  if (!jwt || !hasSecret(jwt) || !secret) return say("jwt-verdict", "");
  let verdict: [string, string];
  try {
    const right = await checkSecret(jwt, $<HTMLInputElement>("jwt-base64").checked ? fromBase64(secret.replace(/-/g, "+").replace(/_/g, "/")) : fromText(secret));
    verdict = right ? ["This is the secret. Whoever knows it can make tokens.", "success"] : ["This isn't the secret, or the token was changed.", "error"];
  } catch (e) {
    verdict = [(e as Error).message, "error"];
  }
  if (mine === run) say("jwt-verdict", ...verdict);
}

export function jwtReader(): void {
  $("jwt-input").addEventListener("input", show);
  $("jwt-secret").addEventListener("input", () => void check());
  $("jwt-base64").addEventListener("change", () => void check());
}
