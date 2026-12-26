import { flawtrail } from "@flawtrail/plugin-kit/view";

const $ = (id: string) => document.getElementById(id)!;
let text = "";

try {
  const rows = await load();
  $("rows").replaceChildren(
    ...rows.map(({ severity, count }) => {
      const tr = document.createElement("tr");
      for (const value of [severity, String(count)]) tr.insertCell().textContent = value;
      return tr;
    }),
  );
  text = rows.map((r) => `${r.severity}: ${r.count}`).join("\n");
} catch (e) {
  $("error").textContent = (e as Error).message;
  $("error").hidden = false;
}

function load() {
  return flawtrail.call<{ severity: string; count: number }[]>("overview");
}

$("copy").addEventListener("click", () => void flawtrail.copy(text).then(() => flawtrail.toast("Copied")));
$("download").addEventListener("click", () => void flawtrail.download("severities.txt", text));
$("toast").addEventListener("click", () => void flawtrail.ready.then(({ person }) => flawtrail.toast(`Hello, ${person.name}`)));
