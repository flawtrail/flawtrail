import { SMTP_SECURITY, type SmtpSecurity } from "@flawtrail/core";
import { emailProblem, retryEmails } from "@flawtrail/db";
import { z } from "zod";

const PORT = "The port is a number from 1 to 65535.";
const body = z.object({
  enabled: z.boolean().optional(),
  host: z.union([z.literal(""), z.string().trim().toLowerCase().max(253).regex(/^[a-z0-9]([a-z0-9._-]*[a-z0-9])?$/, "Enter only the server's host name or IP address, such as mail.example.com.")]).optional(),
  port: z.number({ error: PORT }).int(PORT).min(1, PORT).max(65535, PORT).optional(),
  security: z.enum(Object.keys(SMTP_SECURITY) as [SmtpSecurity]).optional(),
  user: z.string().trim().max(200).regex(/^\P{C}*$/u).optional(),
  /** A new password; "" removes the stored one; omit to keep it. */
  password: z.string().max(500).optional(),
  from: z.union([z.literal(""), z.string().trim().email().max(200)]).optional(),
  details: z.boolean().optional(),
});

export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "settings.manage");
  const b = await readValid(event, body);
  await orgSettings();
  const o = await prisma.$transaction(async (tx) => {
    // Two changes at once must not leave one's password with the other's server.
    await tx.$queryRaw`SELECT 1 FROM "OrgSettings" WHERE id = 'org' FOR UPDATE`;
    const now = await tx.orgSettings.findUniqueOrThrow({ where: { id: "org" } });
    // The stored password was given for one server and one way to reach it. It
    // never goes anywhere else, whoever changes the address.
    const moved = (b.host ?? now.smtpHost) !== now.smtpHost || (b.port ?? now.smtpPort) !== now.smtpPort || (b.security ?? now.smtpSecurity) !== now.smtpSecurity;
    const saved = await tx.orgSettings.update({
      where: { id: "org" },
      data: {
        emailEnabled: b.enabled,
        smtpHost: b.host,
        smtpPort: b.port,
        smtpSecurity: b.security,
        smtpUser: b.user,
        smtpPassword: b.password ? encryptSecret(b.password) : b.password === "" || moved ? "" : undefined,
        emailFrom: b.from,
        emailDetails: b.details,
      },
    });
    const problem = saved.emailEnabled ? emailProblem(saved) : null;
    // Thrown in the transaction, so nothing of it is kept.
    if (problem) throw createError({ statusCode: 409, statusMessage: b.enabled || !now.emailEnabled ? problem : `${problem} Or turn email off first.` });
    return saved;
  });
  // What failed because of the old settings doesn't wait for its next turn.
  await retryEmails(prisma);
  await recordActivity(event, {
    actor: user.id,
    action: "updated_email_settings",
    entityType: "settings",
    entityId: "email",
    metadata: { changed: Object.keys(b), server: o.smtpHost ? `${o.smtpHost}:${o.smtpPort}` : "", enabled: o.emailEnabled },
  });
  return { ok: true };
});
