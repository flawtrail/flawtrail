/** What went wrong with an upload, in words that are safe to show, and the HTTP status that fits. */
export class AssetError extends Error {
  constructor(
    readonly status: number,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}
