/** Something about locking away that a person can read and act on. `again`: it can work later, without anybody doing anything. */
export class LockError extends Error {
  constructor(
    message: string,
    readonly again = false,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}
