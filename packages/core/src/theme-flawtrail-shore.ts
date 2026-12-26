// The shore on the last page of the Flawtrail theme: the one the app opens with
// (apps/web/app/components/app/FjordLandscape.vue), standing upright. Theme code can't
// use one shape many times, so the trees are drawn out here, each row of them in one path.

/** A fir with its foot at 0, 0. */
const FIR = [[1, 0], [-1, 0], [-1.3, -5], [-9.3, -4], [-4.3, -10], [-8.3, -9], [-3.3, -16], [-7.3, -15], [-2.3, -22], [-5.3, -21], [-1.3, -28], [-3.3, -27], [0, -38], [2.9, -27], [0.9, -28], [5.2, -20], [2.2, -21], [6.6, -14], [3, -15], [8, -9], [4, -10], [8, -4], [1, -5]] as const;
const fir = (x: number, y: number, size: number) => `M${FIR.map(([dx, dy]) => `${(x + dx * size).toFixed(1)} ${(y + dy * size).toFixed(1)}`).join("L")}Z`;

const firs = (count: number, start: number, span: number, y: number, slope: number, height: number) =>
  Array.from({ length: count }, (_, i) => {
    const x = (i + Math.sin(i * 65) * 0.48) / count;
    return fir(start + span * x, y - x * slope + 3 * Math.cos(x * 13), (0.35 + 0.65 * x) * (1 + Math.cos(i * 28) * 0.47) * height);
  }).join("");

/** 210 by 297 mm: the right end of the shore, under a sky that goes on. A Word file has only the lower part. */
const BOX = { x: 340, y: -394, width: 420, height: 594 };

export const SHORE = `<svg class="fl-shore" viewBox="${BOX.x} ${BOX.y} ${BOX.width} ${BOX.height}" width="600" height="300" fill="none" preserveAspectRatio="xMaxYMax slice" role="img" :aria-label="lang === 'nb' ? 'En fjord i morgenlys' : 'A fjord in the morning'">
  <defs>
    <linearGradient id="fl-sky" x2="0" y2="1"><stop stop-color="#f1f0ff" /><stop offset="0.45" stop-color="#e3e1ff" /><stop offset="0.68" stop-color="#e2dafb" /><stop offset="0.84" stop-color="#ffebea" /></linearGradient>
    <radialGradient id="fl-light"><stop stop-color="#ffddc9" /><stop offset="1" stop-color="#ffddc9" stop-opacity="0" /></radialGradient>
    <linearGradient id="fl-water" x2="0.25" y2="1"><stop stop-color="#ffebea" /><stop offset="1" stop-color="#aaa9ec" /></linearGradient>
    <linearGradient id="fl-mist" x2="0" y2="1"><stop stop-color="#aaa9ec" /><stop offset="1" stop-color="#fff6fa" /></linearGradient>
  </defs>
  <path fill="url(#fl-sky)" d="M0 ${BOX.y}h760V200H0z" />
  <ellipse fill="url(#fl-light)" cx="415" cy="92" rx="280" ry="118" />
  <circle cx="423" cy="81" r="38" fill="#fff8e7" />
  <path fill="#fff6fa" fill-opacity="0.62" d="M439 67l43-3q24-6 39-1l33 4zM343 77l20-3 42 3z" />
  <path fill="#fff6fa" fill-opacity="0.45" d="M536 31l43-4q9-7 22-3 17-2 32 5l23 2zM504 39l23-3 45 3z" />
  <path stroke="#494b9b" stroke-opacity="0.8" stroke-width="1.3" stroke-linecap="round" d="M474 6q6-1 10 4 1-6 9-8M447 17q4-1 7 2 1-4 6-5M502-6q4-1 7 2 2-4 6-5" />
  <path fill="#d9c6ed" d="m0 100 98-22 41 10 50-24 28 15 32-8 35 21 49-13 8 3 14-4 45 28 40-14 19-16 10-1 37-18 37 20 49-26 42 16 29-23 97-31v139H0Z" />
  <path fill="url(#fl-mist)" d="m0 60 54 8 70-34 38 18 27-4 34 20 18 4 51 33 37-8 32 10 29 12 84-26 31-21 29 6 33-31 17 6 14-5 53 23 69-32 40-6v126H0Z" />
  <path fill="#fff6fa" fill-opacity="0.55" d="m567 47-9 19-12 2-21 23 9-13Zm-62 25-9 11-17 9-14 4 11-5Z" />
  <path fill="#8688d7" fill-opacity="0.72" d="m350 141 55-17 51-6 24-12 26-6 27-14 30-9 35-16 46 16 69-50 47-10v137H350Z" />
  <path fill="#8688d7" d="m0 98 112-17 40 14 15 2 28 17 58 10 28 11 55 7 6 5H0Z" />
  <path fill="url(#fl-water)" d="M0 144h760v56H0z" />
  <path fill="#8688d7" d="M0 140h313l62 5-68 4 41 5-88 4L0 182Z" />
  <path fill="#6264bd" d="m760 39-49 14-42 22-31 4-73 36-58 12-64 17 2 1 120 4 78 8h117Z" />
  <path fill="#aaa9ec" fill-opacity="0.75" d="m760 154-228-9-61 4 44 6 102 14 117 31h26z" />
  <path stroke="#fff6fa" stroke-opacity="0.78" stroke-linecap="round" d="M336 147h59m43 0h29m-116 10h25m42 1h109m-87 10h27m-160 7h89m23 10h48m-227 6h68m207-21h40" />
  <path stroke="#fff6fa" stroke-opacity="0.78" stroke-linecap="round" stroke-width="2" d="M392 149h53m-32 3h57m-76 5h37m-54 5h78m-42 4h21m-29 6h51m-72 7h40m-15 11h23m-12 6h32" />
  <path fill="#494b9b" d="m438 162 34-9 36 2 54-13 26 1 72-14 50 1 50-15v61l-79-6-57-1-78-7Z" />
  <path fill="#494b9b" d="${firs(65, 458, 312, 159, 39, 0.46)}" />
  <path fill="#303478" d="m525 200 61-7 22-9 35-3 47-12 34-2 36-16v49Z" />
  <path fill="#303478" d="${firs(44, 567, 202, 204, 42, 1.25)}${fir(705, 177, 2.1)}${fir(742, 166, 2.55)}" />
</svg>
`;
