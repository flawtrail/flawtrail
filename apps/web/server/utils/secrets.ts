import { decryptSecret } from "@flawtrail/db";

// Encrypting stored secrets and signing tokens live in @flawtrail/db, shared
// with the worker.

/** "••••1234" for showing that a secret is set without revealing it. */
export function maskSecret(stored: string | null | undefined): string {
  const plain = (() => {
    try {
      return decryptSecret(stored);
    } catch {
      return "";
    }
  })();
  return plain ? `••••${plain.slice(-4)}` : "";
}

export { encryptSecret, decryptSecret } from "@flawtrail/db";
/** A signed, expiring token: payload.exp.sig (used for print links the PDF worker opens). */
export { printSubject, printedEngagement, signToken, themePrintSubject, verifyToken } from "@flawtrail/db";
