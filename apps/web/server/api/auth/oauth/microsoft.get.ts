import type { H3Event } from "h3";

export default defineEventHandler(async (event) => {
  rememberNext(event);
  const p = (await loadAuthProviders()).find((x) => x.id === "microsoft");
  if (!p?.enabled || !p.ready) return oauthFailure(event, "Microsoft sign-in isn't set up.");
  return defineOAuthMicrosoftEventHandler({
    config: {
      clientId: p.clientId,
      clientSecret: p.clientSecret,
      tenant: p.tenant,
      scope: p.scopes.length ? p.scopes : ["User.Read", "openid", "email", "profile"],
      redirectURL: oauthRedirectUrl(event, "microsoft"),
    },
    async onSuccess(rev, { user }) {
      const ev = rev as unknown as H3Event;
      try {
        const u = user as unknown as Record<string, unknown>;
        await completeExternalSignIn(ev, p, {
          sub: String(u.id ?? ""),
          email: (u.mail as string) || (u.userPrincipalName as string) || null,
          name: (u.displayName as string) || null,
          emailVerified: microsoftEmailVerified(p.tenant),
        });
        return oauthDone(ev);
      } catch (e) {
        return oauthFailure(ev, (e as { statusMessage?: string }).statusMessage ?? "Sign-in failed.");
      }
    },
    onError(rev, error) {
      const ev = rev as unknown as H3Event;
      console.error("[oauth:microsoft]", error);
      return oauthFailure(ev, "Microsoft sign-in failed. Try again.");
    },
  })(event as never);
});
