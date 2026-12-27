import { chromium, type Browser } from "@playwright/test";

// Screenshots of made-up screens, each different, with what makes real ones heavy: small
// text everywhere, a desktop picture behind it, photos on the page. Flat colours would
// compress to nothing and prove nothing.

export type Size = "laptop" | "desktop" | "phone";
const SIZES: Record<Size, { width: number; height: number; scale: number }> = {
  // 2560x1440, 3840x2160 and 1179x2556 pixels.
  laptop: { width: 1280, height: 720, scale: 2 },
  desktop: { width: 1920, height: 1080, scale: 2 },
  phone: { width: 393, height: 852, scale: 3 },
};

/** Of every ten: five from a laptop, four from a big screen, one from a phone. */
export const sizeOf = (n: number): Size => (n % 10 === 9 ? "phone" : n % 10 < 5 ? "laptop" : "desktop");

/** Runs in the page. Draws screen number n. */
function draw({ n, phone }: { n: number; phone: boolean }) {
  let seed = n * 7919 + 17;
  const random = () => ((seed = (seed * 48_271) % 2_147_483_647) - 1) / 2_147_483_646;
  const pick = (list: string[]) => list[Math.floor(random() * list.length)]!;
  const { innerWidth: w, innerHeight: h, devicePixelRatio: ratio } = window;
  /** Hills in a mist, with the grain of a photo. */
  const photo = (width: number, height: number) => {
    const c = document.createElement("canvas");
    c.width = width * ratio;
    c.height = height * ratio;
    c.style.cssText = `width:${width}px;height:${height}px;display:block`;
    const g = c.getContext("2d")!;
    const hue = random() * 360;
    const sky = g.createLinearGradient(0, 0, 0, c.height);
    sky.addColorStop(0, `hsl(${hue} 45% 70%)`);
    sky.addColorStop(1, `hsl(${hue + 50} 50% 40%)`);
    g.fillStyle = sky;
    g.fillRect(0, 0, c.width, c.height);
    for (let layer = 0; layer < 7; layer++) {
      g.fillStyle = `hsl(${hue + layer * 14} 35% ${62 - layer * 8}%)`;
      g.beginPath();
      g.moveTo(0, c.height);
      const [a, b, p] = [random() * 0.01 + 0.002, random() * 0.03, random() * 9];
      for (let x = 0; x <= c.width; x += 3) g.lineTo(x, c.height * (0.3 + layer * 0.09) + Math.sin(x * a + p) * c.height * 0.07 + Math.sin(x * b) * c.height * 0.012);
      g.lineTo(c.width, c.height);
      g.fill();
    }
    const pixels = g.getImageData(0, 0, c.width, c.height);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const grain = (random() - 0.5) * 14;
      for (let k = 0; k < 3; k++) pixels.data[i + k]! += grain;
    }
    g.putImageData(pixels, 0, 0);
    return c;
  };
  const el = (html: string, css: string, into: HTMLElement) => {
    const d = document.createElement("div");
    d.style.cssText = css;
    d.innerHTML = html;
    into.append(d);
    return d;
  };
  document.body.style.cssText = "margin:0;overflow:hidden;font:12px/1.45 'Segoe UI',system-ui,sans-serif;color:#1c2733;background:#fff";
  if (!phone) document.body.append(photo(w, h));
  const names = ["Kelpie Pay", "Brinefox", "Mossgate", "Fernlight", "Nordlys Energi"];
  const host = `${pick(["portal", "api", "admin", "pay"])}.${pick(["kelpie", "brinefox", "mossgate", "fernlight"])}.example`;
  const page = el("", phone ? "position:absolute;inset:0;background:#fff;overflow:hidden" : `position:absolute;left:3%;top:4%;width:${n % 2 ? 62 : 72}%;height:88%;background:#fff;border-radius:8px;overflow:hidden;box-shadow:0 20px 60px #0008`, document.body);
  el(`&#9679; &#9679; &#9679; &nbsp; https://${host}/orders?account=${10_000 + n}`, "background:#e8ecef;padding:8px 14px;color:#445", page);
  const top = el(`<b style="font-size:20px">${pick(names)}</b> &nbsp; Orders &nbsp; Refunds &nbsp; Payouts &nbsp; Reports &nbsp; Settings`, "padding:14px;border-bottom:1px solid #dde", page);
  top.id = "top";
  const pictures = el("", "display:flex;gap:10px;padding:10px 14px", page);
  for (let i = 0; i < (phone ? 1 : 3); i++) pictures.append(photo(phone ? w - 28 : w * 0.17, h * 0.17));
  const rows = Array.from({ length: 60 }, (_, i) => `<tr><td>#${n}${1000 + i}</td><td>${pick(["Ada", "Birk", "Celine", "Dag", "Eira", "Falk"])} ${pick(["Holm", "Lien", "Strand", "Vik", "Moen"])}</td><td>${Math.floor(random() * 90_000) / 100} EUR</td><td>${pick(["Paid", "Refunded", "Waiting", "Failed"])}</td><td>${Math.floor(random() * 1e12).toString(36)}</td><td>2026-0${1 + Math.floor(random() * 9)}-1${Math.floor(random() * 9)} 1${Math.floor(random() * 9)}:2${Math.floor(random() * 9)}</td></tr>`).join("");
  el(`<table style="width:100%;border-spacing:0 3px">${rows}</table>`, "padding:0 14px", page);
  if (phone) return;
  const lines = Array.from({ length: 80 }, (_, i) => {
    const hex = Array.from({ length: 4 }, () => Math.floor(random() * 0xffff_ffff).toString(16).padStart(8, "0")).join("");
    return i % 9 === 0 ? `<span style="color:#7ee787">GET /v1/orders/${n}${i} HTTP/1.1</span>` : i % 4 === 0 ? `<span style="color:#79c0ff">x-request-id:</span> ${hex}` : `{"id":${1000 + i},"iban":"XX${Math.floor(random() * 1e14)}","token":"${hex.slice(0, 20)}"}`;
  }).join("<br>");
  el(lines, "position:absolute;right:2%;top:12%;width:38%;height:80%;background:#0d1117f2;color:#d5dbe3;font:11.5px/1.5 Consolas,monospace;padding:14px;border-radius:8px;overflow:hidden;box-shadow:0 20px 60px #000a;word-break:break-all", document.body);
}

export async function openMaker(): Promise<{ make: (n: number, size?: Size) => Promise<Buffer>; pdf: (n: number) => Promise<Buffer>; close: () => Promise<void> }> {
  const browser: Browser = await chromium.launch({ channel: process.env.E2E_CHANNEL || undefined });
  return {
    async make(n, size = sizeOf(n)) {
      const { width, height, scale } = SIZES[size];
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
      try {
        // tsx gives functions a name with a helper that the page doesn't have.
        await page.evaluate("globalThis.__name = (f) => f");
        await page.evaluate(draw, { n, phone: size === "phone" });
        return await page.screenshot({ type: "png" });
      } finally {
        await page.close();
      }
    },
    async pdf(n) {
      const page = await browser.newPage();
      try {
        await page.setContent(`<h1>Scan ${n}</h1>${"<p>Port 443 is open on 10.20.4.17 and answers with an old version.</p>".repeat(400)}`);
        return await page.pdf({ format: "A4" });
      } finally {
        await page.close();
      }
    },
    close: () => browser.close(),
  };
}
