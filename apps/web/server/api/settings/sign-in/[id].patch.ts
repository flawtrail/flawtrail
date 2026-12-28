import { BUILTIN_ROLES, PLUGIN_ROLE } from "@flawtrail/core";
import { z } from "zod";

const body = z.object({
  label: z.string().trim().max(60).optional(),
  enabled: z.boolean().optional(),
  clientId: z.string().trim().max(300).optional(),
  /** New secret; omit to keep the stored one. */
  clientSecret: z.string().trim().max(500).optional(),
  tenant: z.string().trim().max(120).optional(),
  issuer: z.union([z.literal(""), z.string().trim().url().max(300)]).optional(),
  scopes: z.string().max(300).optional(),
  autoProvision: z.boolean().optional(),
  defaultRoleKey: z.string().max(60).optional(),
  allowedDomains: z.string().max(500).optional(),
  groupSync: z.boolean().optional(),
  groupsClaim: z.string().trim().max(200).optional(),
});

export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "settings.manage");
  const id = param(event);
  if (id !== "microsoft" && id !== "oidc") notFound("That sign-in method");
  const b = await readValid(event, body);
  if (b.defaultRoleKey && (b.defaultRoleKey === PLUGIN_ROLE || !(await prisma.role.findUnique({ where: { key: b.defaultRoleKey } })))) throw createError({ statusCode: 400, statusMessage: "Choose a role that exists." });
  if (b.defaultRoleKey && BUILTIN_ROLES.some((r) => r.agent && r.key === b.defaultRoleKey)) throw createError({ statusCode: 400, statusMessage: "The agent role is only for AI agents. Choose a role for people." });
  await orgSettings();
  const p = await prisma.$transaction(async (tx) => {
    // Passwords and this can't both be turned off at once.
    const [org] = await tx.$queryRaw<{ passwordLogin: boolean }[]>`SELECT "passwordLogin" FROM "OrgSettings" WHERE id = 'org' FOR UPDATE`;
    const now = await tx.authProvider.findUnique({ where: { id } });
    // The stored secret was given for one service. It never goes to another, whoever changes the address.
    const moved = b.issuer !== undefined && b.issuer !== (now?.issuer ?? "");
    const data = { ...b, clientSecret: b.clientSecret ? encryptSecret(b.clientSecret) : b.clientSecret === "" || moved ? "" : undefined };
    await tx.authProvider.upsert({
      where: { id },
      update: data,
      create: { id, type: id, label: b.label || (id === "microsoft" ? "Microsoft" : "Single sign-on"), ...data },
    });
    const providers = await loadAuthProviders(tx);
    const p = providers.find((x) => x.id === id)!;
    // Thrown in the transaction, so nothing of it is kept.
    if (p.enabled && !p.ready) {
      const wants = id === "microsoft" ? "the client ID, secret and tenant" : "the issuer, client ID and secret";
      throw createError({ statusCode: 409, statusMessage: b.enabled && !now?.enabled ? `Add ${wants} before turning this on.` : moved && now?.clientSecret ? "The issuer changed, so enter the client secret again." : `This needs ${wants}. Or turn it off first.` });
    }
    if (b.groupSync && !p.groupSync) throw createError({ statusCode: 409, statusMessage: "Groups can only be synced from one tenant. Enter your tenant ID instead of \"common\" first." });
    // What people were in isn't kept when nobody uses it.
    if (b.groupSync === false) await tx.oAuthIdentity.updateMany({ where: { provider: id }, data: { groups: [], groupsAt: null } });
    if (!org?.passwordLogin && !providers.some((x) => x.enabled && x.ready)) throw createError({ statusCode: 409, statusMessage: "This is the only way to sign in. Turn on passwords first." });
    return p;
  });
  await recordActivity(event, { actor: user.id, action: "updated_auth_provider", entityType: "settings", entityId: id, metadata: { changed: Object.keys(b), enabled: p.enabled } });
  return { ok: true };
});
