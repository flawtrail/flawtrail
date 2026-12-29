import { AssetError, demoOn, demoResetEvery, s3Settings } from "@flawtrail/db";

const MIN = 32;

/**
 * What is wrong with the secrets a server is about to start with, or null.
 * With the example values from the repository, anyone could make sessions and
 * read stored keys.
 */
export function secretsProblem(env: Record<string, string | undefined>): string | null {
  const bad = (["NUXT_APP_SECRET", "SECRETS_KEY"] as const).filter((k) => {
    const v = env[k]?.trim() ?? "";
    return v.length < MIN || v.startsWith("change-me");
  });
  if (bad.length) return `Set ${bad.join(" and ")} to a random value of ${MIN} or more characters. "pnpm setup:env" writes a new .env with them, or use: openssl rand -base64 48`;
  return env.NUXT_APP_SECRET!.trim() === env.SECRETS_KEY!.trim() ? "NUXT_APP_SECRET and SECRETS_KEY are the same. Give each its own random value." : null;
}

/** What is wrong with where files are to be kept, or null. */
export function storageProblem(env: Record<string, string | undefined>): string | null {
  try {
    s3Settings(env);
    return null;
  } catch (e) {
    if (e instanceof AssetError) return e.message;
    throw e;
  }
}

/** What is wrong with the settings of a demo, or null. */
export function demoProblem(env: Record<string, string | undefined>): string | null {
  if (!demoOn(env)) return null;
  try {
    demoResetEvery(env);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}
