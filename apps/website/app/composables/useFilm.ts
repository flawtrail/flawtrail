/** Where the film and its picture are (nuxt.config.ts). The types are said here, because apps/video reads these components without Nuxt's. */
export const useFilm = () => useRuntimeConfig().public.film as { src: string; poster: string };
