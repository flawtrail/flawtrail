/** The same value for as long as what is in it stays the same: a refresh brings everything anew, and nothing has to be drawn again for that. */
export const useSteady = <T>(get: () => T) =>
  computed<T>((old) => {
    const now = get();
    return old !== undefined && JSON.stringify(old) === JSON.stringify(now) ? old : now;
  });
