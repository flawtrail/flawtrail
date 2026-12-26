// The types of Node aren't here: the code of this package also runs in a browser.
declare const process: { threadCpuUsage(since?: { user: number; system: number }): { user: number; system: number } };

/** How long this thread has worked since, in milliseconds. Other programs on a busy machine don't count, as they do on a clock. */
export function stopwatch(): () => number {
  const from = process.threadCpuUsage();
  return () => {
    const { user, system } = process.threadCpuUsage(from);
    return (user + system) / 1000;
  };
}
