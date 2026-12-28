import { and, there } from "@flawtrail/db";

export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  const [user, sessions, passkeys, org, codesLeft] = await Promise.all([
    db.User.where({ id: me.id }).select("email", "name", "title", "phone", "locale", "passwordHash", "totpSince").include("identities", (o) => o.select("provider", "email")).first().then(there),
    db.UserSession.where((u) => and(u.userId.eq(me.id), u.waitsFor.eq(""), u.expiresAt.gt(new Date()))).orderBy((u) => u.lastSeenAt.desc()).all(),
    db.Passkey.where({ userId: me.id }).orderBy((p) => p.createdAt.asc()).select("id", "name", "synced", "createdAt", "lastUsedAt").all(),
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
