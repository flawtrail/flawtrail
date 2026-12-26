import { AssetError } from "../files/error";
import { CheckError } from "../health";

/** What went wrong with a backup, in words that are safe to keep and show. */
export class BackupError extends Error {}

/** Those words, or none when the error could hold an address or a password. */
export const backupWords = (e: unknown): string | null => (e instanceof BackupError || e instanceof AssetError || e instanceof CheckError ? e.message : null);
