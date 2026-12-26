// Sign-in methods for Settings → Sign-in. Secrets are masked; values pinned
// by environment variables are marked so the page can show them read-only.
export default defineEventHandler(async (event) => {
  await requirePermission(event, "settings.manage");
  const withPassword = { isActive: true, kind: "human", passwordHash: { not: null } };
  const [providers, rows, o, roles, passkeyPeople, passwordPeople, secondStepPeople] = await Promise.all([loadAuthProviders(), prisma.authProvider.findMany(), orgSettings(), prisma.role.findMany({ orderBy: { name: "asc" }, select: { key: true, name: true } }), prisma.user.count({ where: { isActive: true, passkeys: { some: {} } } }), prisma.user.count({ where: withPassword }), prisma.user.count({ where: { ...withPassword, totpSince: { not: null } } })]);
  return {
    passwordLogin: o.passwordLogin,
    passkeyLogin: o.passkeyLogin,
    /** False until the server knows its public https address. */
    passkeysReady: !!currentPasskeySite(event),
    passkeyPeople,
    twoFactorRequired: o.twoFactorRequired,
    /** False while they signed in with a password alone: they set up their own second step first. */
    mayRequireSecondStep: currentSignInMethod(event) !== "password",
    passwordPeople,
    secondStepPeople,
    roles,
    providers: providers.map((p) => {
      const row = rows.find((r) => r.id === p.id);
      return {
        id: p.id,
        label: p.label,
        enabled: p.enabled,
        ready: p.ready,
        fromEnv: p.fromEnv,
        clientId: p.clientId,
        secretHint: p.fromEnv ? "Set in the environment" : maskSecret(row?.clientSecret),
        tenant: p.tenant,
        issuer: p.issuer,
        scopes: p.scopes.join(" "),
        autoProvision: p.autoProvision,
        defaultRoleKey: p.defaultRoleKey,
        allowedDomains: p.allowedDomains.join(", "),
        groupSync: p.groupSync,
        groupsClaim: p.groupsClaim,
        callbackUrl: oauthRedirectUrl(event, p.id),
      };
    }),
  };
});
