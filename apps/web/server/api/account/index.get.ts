export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  const [user, sessions, passkeys, org, codesLeft] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: me.id }, select: { email: true, name: true, title: true, phone: true, locale: true, passwordHash: true, totpSince: true, identities: { select: { provider: true, email: true } } } }),
    prisma.userSession.findMany({ where: { userId: me.id, waitsFor: "", expiresAt: { gt: new Date() } }, orderBy: { lastSeenAt: "desc" } }),
    prisma.passkey.findMany({ where: { userId: me.id }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, synced: true, createdAt: true, lastUsedAt: true } }),
    orgSettings(),
    recoveryCodesLeft(me.id),
  ]);
  const current = currentSessionId(event);
  const language = await languageOf(event);
  const site = currentPasskeySite(event);
  const passkeyState = !org.passkeyLogin ? ("off" as const) : site ? ("on" as const) : ("not_set_up" as const);
  const withPassword = await confirmsWithPassword(user);
  return {
    email: user.email,
    name: user.name,
    title: user.title,
    phone: user.phone,
    /** The language they chose; null: that of the organisation. */
    locale: user.locale,
    organisationLanguage: org.appLanguage,
    role: me.roleName,
    hasPassword: !!user.passwordHash,
    identities: user.identities,
    passkeys: passkeys.map((p) => ({ ...p, createdAt: p.createdAt.toISOString(), lastUsedAt: p.lastUsedAt?.toISOString() ?? null })),
    /** on, off (an administrator turned them off) or not_set_up (the server has no public address). */
    passkeyState,
    /** Adding a passkey asks for the password; otherwise for a recent sign-in. */
    confirmsWithPassword: withPassword,
    secondStep: {
      since: user.totpSince?.toISOString() ?? null,
      recoveryCodesLeft: codesLeft,
      /** Only a password needs one. */
      offered: withPassword,
      required: org.twoFactorRequired,
    },
    sessions: sessions.map((s) => sessionRow(s, current, language)),
  };
});
