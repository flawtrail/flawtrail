/** Lets the browser answer the person and draw, and goes on when it has time again. */
export function breathe(): Promise<void> {
  const { scheduler } = globalThis as { scheduler?: { postTask?: (task: () => void) => Promise<unknown> } };
  return new Promise((resolve) => (scheduler?.postTask ? void scheduler.postTask(resolve) : setTimeout(resolve)));
}
