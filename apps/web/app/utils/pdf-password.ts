/** The password on the PDFs of an engagement. Each time somebody asks for it, that is in the audit log. */
export const readPdfPassword = async (engagementId: string): Promise<string> =>
  (await api<{ password: string }>(`/api/engagements/${engagementId}/pdf-password/show`, { method: "POST" })).password;

/** Copies it without showing it. api() has said why when that doesn't work. */
export async function copyPdfPassword(engagementId: string): Promise<void> {
  const password = await readPdfPassword(engagementId).catch(() => "");
  if (password) await copyText(password, "Password copied");
}
