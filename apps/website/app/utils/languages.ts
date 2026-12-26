/** The pages that are also in Norwegian. flawtrail.no leads to them. The guides are in English only. */
export const IN_NORWEGIAN: Record<string, string> = { "/": "/no", "/pricing": "/no/priser", "/about": "/no/om", "/privacy": "/no/personvern" };

export const isNorwegian = (path: string) => /^\/no(\/|$)/.test(path);

/** The same page in the other language, if there is one. */
export const twinOf = (path: string): string | undefined => IN_NORWEGIAN[path] ?? Object.keys(IN_NORWEGIAN).find((en) => IN_NORWEGIAN[en] === path);
