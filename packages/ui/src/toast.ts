import { createToaster } from "@ark-ui/vue/toast";

// One app-wide toaster. Every mutating action reports through it.
const EDGE = "1rem";
export const toaster = createToaster({ placement: "bottom-end", overlap: true, gap: 10, max: 4, offsets: { top: EDGE, left: EDGE, right: EDGE, bottom: `var(--sk-toast-bottom, ${EDGE})` } });

/** What a message needs above a sheet to be read there. */
const ROOM = 160;

/**
 * Messages are above a bar with the button that saves ([data-save-bar]) when it is where they would be, above the buttons of the
 * dialog in front, or above a sheet from below ([data-bottom-sheet]) that leaves room for them. For when one of these comes or goes.
 */
export function clearSaveBar() {
  if (typeof document === "undefined") return;
  const front = [...document.querySelectorAll<HTMLElement>("[data-save-bar], [data-bottom-sheet]")].at(-1);
  // A sheet slides in, so its height says where it will be.
  const sheet = front?.dataset.bottomSheet !== undefined;
  const at = front?.getBoundingClientRect();
  const fromBottom = !front || !at ? 0 : sheet ? front.offsetHeight : innerHeight - at.top;
  if (at && fromBottom > 0 && (sheet ? innerHeight - fromBottom >= ROOM : innerHeight - at.bottom < 120)) document.documentElement.style.setProperty("--sk-toast-bottom", `${Math.round(fromBottom) + 8}px`);
  else document.documentElement.style.removeProperty("--sk-toast-bottom");
}

/** With the only way back in it, a message stays until it is closed: `duration: Infinity`, and an `id` so that the next one takes its place. */
type Opts = { description?: string; duration?: number; action?: { label: string; onClick: () => void }; id?: string };

function create(type: "success" | "error" | "info" | "loading" | "warning", title: string, opts: Opts = {}) {
  clearSaveBar();
  // Only keys that are set: an explicit `id: undefined` replaces the generated id.
  return toaster.create({
    ...(opts.id ? { id: opts.id } : {}),
    ...(opts.description ? { description: opts.description } : {}),
    ...(opts.action ? { action: opts.action } : {}),
    title,
    type,
    duration: opts.duration ?? (type === "error" ? 8000 : type === "loading" ? Infinity : 4000),
  });
}

export const toast = {
  success: (title: string, opts?: Opts) => create("success", title, opts),
  error: (title: string, opts?: Opts) => create("error", title, opts),
  info: (title: string, opts?: Opts) => create("info", title, opts),
  warning: (title: string, opts?: Opts) => create("warning", title, opts),
  loading: (title: string, opts?: Opts) => create("loading", title, opts),
  update: (id: string, patch: { title?: string; description?: string; type?: "success" | "error" | "info" | "loading"; duration?: number; action?: Opts["action"] }) =>
    toaster.update(id, { ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)), duration: patch.duration ?? (patch.type === "loading" ? Infinity : 5000) }),
  dismiss: (id?: string) => toaster.dismiss(id),
};
