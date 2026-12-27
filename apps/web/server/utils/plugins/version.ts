/** The version of Flawtrail that runs here, which a plugin can be too new for. */
export const flawtrailVersion = (): string => useRuntimeConfig().public.version;
