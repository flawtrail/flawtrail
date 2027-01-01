import type { BinaryFileData, BinaryFiles, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";

export type Drawing = { elements: readonly OrderedExcalidrawElement[]; files: BinaryFiles; background: string };
export type Shape = { name: string; color: string; icon: string };
export type Board = {
  unchanged: false;
  id: string; title: string; revision: number; content: Drawing; author: string; label: string;
  writable: boolean; libraries: { name: string; items: Shape[] }[];
};
export const endpoint = "/api/whiteboards";
export function templates() { return [
  { name: $t('plugins.boards.blank'), icon: "plus" },
  { name: $t('plugins.boards.service'), icon: "workflow" },
  { name: $t('plugins.boards.network'), icon: "network" },
  { name: $t('plugins.boards.login'), icon: "lock" },
]; }

export async function engine() {
  // This server-only diagnostic stays English for developers. The editor runs only in the browser.
  if (import.meta.server) throw new Error("Excalidraw requires a browser");
  (window as Window & { EXCALIDRAW_ASSET_PATH?: string }).EXCALIDRAW_ASSET_PATH = location.origin + "/_whiteboard/";
  const [sdk] = await Promise.all([import("@excalidraw/excalidraw"), import("@excalidraw/excalidraw/index.css")]);
  return sdk;
}

export type Engine = Awaited<ReturnType<typeof engine>>;

// Rasterise only the application's own icon. The resulting group is portable
// in an Excalidraw file, with editable labels and no external image references.
export async function symbolFile(icon: SVGElement, color: string): Promise<BinaryFileData> {
  const svg = icon.cloneNode(true) as SVGElement;
  svg.setAttribute("stroke", color);
  svg.setAttribute("width", "112");
  svg.setAttribute("height", "112");
  const image = new Image();
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(svg));
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 112;
  canvas.getContext("2d")!.drawImage(image, 0, 0);
  return {
    id: crypto.randomUUID() as BinaryFileData["id"], created: Date.now(), mimeType: "image/png",
    dataURL: canvas.toDataURL() as BinaryFileData["dataURL"],
  };
}
export function drawing(api: ExcalidrawImperativeAPI): Drawing {
  // Keep deletion markers for peers still working on an earlier revision.
  const elements = api.getSceneElementsIncludingDeleted().map(e => {
    if (!e.link || /^\/(systems|findings|api\/assets)\/[\w-]+$/.test(e.link)) return e;
    return { ...e, link: null };
  });
  const files = api.getFiles();
  const used = new Set<string | null>(elements.flatMap((e) => !e.isDeleted && e.type === "image" ? [e.fileId] : []));
  return {
    elements, background: api.getAppState().viewBackgroundColor,
    files: Object.fromEntries(Object.entries(files).filter(([id]) => used.has(id))),
  };
}

export function renderOptions(scene: Drawing) {
  return {
    elements: scene.elements.filter(e => !e.isDeleted),
    files: scene.files,
    appState: { viewBackgroundColor: scene.background, exportBackground: true, exportWithDarkMode: false },
    exportPadding: 32,
  };
}
export async function thumbnail(scene: Drawing) {
  const opts = renderOptions(scene);
  if (!opts.elements.length) return "";
  const canvas = await (await engine()).exportToCanvas({ ...opts, maxWidthOrHeight: 540 });
  const data = canvas.toDataURL("image/webp", 0.8);
  return data.length <= 180000 ? data : "";
}

export async function exportDrawing(scene: Drawing, format: "png" | "svg" | "excalidraw") {
  const sdk = await engine();
  const opts = renderOptions(scene);
  if (format === "excalidraw") {
    return new Blob([sdk.serializeAsJSON(opts.elements, opts.appState, opts.files, "local")], { type: "application/json" });
  }
  if (!opts.elements.length) throw new Error($t('plugins.boards.addFirst'));
  if (format === "svg") {
    // Snapshots are illustrations, never links to private workspace records.
    const svg = await sdk.exportToSvg({ ...opts, elements: opts.elements.map(e => ({ ...e, link: null })) });
    return new Blob([svg.outerHTML], { type: "image/svg+xml" });
  }
  return sdk.exportToBlob({ ...opts, mimeType: "image/png", maxWidthOrHeight: 2048 });
}

export async function importDrawing(file: File): Promise<Drawing> {
  if (file.size > 16 * 1024 * 1024) throw new Error($t('plugins.boards.smaller'));
  const data = await file.text().then(JSON.parse).catch(() => null);
  if (data?.type !== "excalidraw" || !Array.isArray(data.elements) || data.elements.length > 10000 ||
    Object.values(data.files ?? {}).some(f => !/^data:image\/(png|jpeg|webp|gif);base64,/.test((f as BinaryFileData)?.dataURL))) {
    throw new Error($t('plugins.boards.drawing'));
  }
  const sdk = await engine();
  return {
    elements: sdk.restoreElements(data.elements, null).filter(e => !e.isDeleted).map(e => ({ ...e, link: null })),
    files: data.files ?? {}, background: data.appState?.viewBackgroundColor ?? "#ffffff",
  };
}

const colors = ["#475569", "#4f46e5", "#0369a1", "#047857", "#b45309", "#be185d"];
export function node(name: string, x: number, y: number, color: string) {
  return {
    type: "rectangle" as const, x, y, width: 180, height: 80, roundness: { type: 3 as const },
    strokeColor: color, backgroundColor: color + "15", fillStyle: "solid" as const, roughness: 0,
    label: { text: name, fontSize: 18, fontFamily: 2, strokeColor: color },
  };
}

export async function starter(index: number): Promise<Drawing> {
  const sdk = await engine();
  const sets = [
    [$t("plugins.boards.app"), $t("plugins.boards.gateway"), $t("plugins.boards.services"), $t("plugins.boards.db"), $t("plugins.boards.queue"), $t("plugins.boards.worker")],
    [$t("plugins.boards.internet"), $t("plugins.boards.firewall"), $t("plugins.boards.balance"), $t("plugins.boards.subnet"), "VPN", $t("plugins.boards.admin")],
    [$t("plugins.boards.browser"), $t("plugins.boards.signIn"), $t("plugins.boards.provider"), $t("plugins.boards.verify"), $t("plugins.boards.session"), $t("plugins.boards.dashboard")],
  ];
  const positions = index === 3 ? [[0, 0], [260, 0], [520, 0], [520, 170], [260, 170], [0, 170]]
    : index === 2 ? [[0, 100], [260, 100], [520, 100], [780, 100], [260, 270], [520, 270]]
    : [[0, 95], [255, 95], [510, 0], [765, 0], [510, 190], [765, 190]];
  const boxes = sets[index - 1]!.map((name, i) => ({
    ...node(name, positions[i]![0]!, positions[i]![1]!, colors[i]!),
    id: "box" + i,
  }));
  const pairs = [[0, 1], [1, 2], [2, 3], [index === 3 ? 3 : 1, 4], [4, 5]];
  const edges = pairs.map(([a, b]) => {
    const from = boxes[a!]!, to = boxes[b!]!;
    const dx = Math.sign(to.x - from.x);
    const dy = dx === 0 ? 1 : 0;
    return {
      type: "arrow" as const, x: from.x + 90 + dx * 95, y: from.y + 40 + dy * 45, roughness: 0, strokeColor: "#64748b",
      points: [[0, 0], [to.x - from.x - dx * 190, to.y - from.y - dy * 90]] as [number, number][],
      start: { id: from.id }, end: { id: to.id },
    };
  });
  return { elements: sdk.convertToExcalidrawElements([...boxes, ...edges]), files: {}, background: "#ffffff" };
}
