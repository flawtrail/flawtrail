/** The address programs use Flawtrail at. It is the one the server knows as its own, because signing in from an app works only there. */
export const useAppOrigin = (): string => useRuntimeConfig().public.origin.replace(/\/+$/, "") || useRequestURL().origin;
