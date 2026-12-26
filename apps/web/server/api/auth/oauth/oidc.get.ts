import type { H3Event } from "h3";

export default defineEventHandler(async (event) => {
  rememberNext(event);
  const p = (await loadAuthProviders()).find((x) => x.id === "oidc");
  if (!p?.enabled || !p.ready) return oauthFailure(event, "Single sign-on isn't set up.");
  let openidConfig;
  try {
    openidConfig = await oidcService(p.issuer);
  } catch (e) {
    console.error("[oauth:oidc]", e);
    return oauthFailure(event, "Your organisation's sign-in doesn't answer. Try again in a moment.");
  }
  return defineOAuthOidcEventHandler({
    config: {
      clientId: p.clientId,
      clientSecret: p.clientSecret,
      openidConfig,
      scope: scopesOf(p),
      redirectURL: oauthRedirectUrl(event, "oidc"),
    },
    async onSuccess(rev, { user, tokens }) {
      const ev = rev as unknown as H3Event;
      try {
        const u = user as unknown as Record<string, unknown>;
        await completeExternalSignIn(ev, p, {
          sub: String(u.sub ?? ""),
          email: (u.email as string) || null,
          name: (u.name as string) || (u.preferred_username as string) || null,
          emailVerified: u.email_verified === true,
          groups: p.groupSync ? claimedGroups(p.groupsClaim, u, tokens.id_token) : null,
        });
        return oauthDone(ev);
      } catch (e) {
        return oauthFailure(ev, (e as { statusMessage?: string }).statusMessage ?? "Sign-in failed.");
      }
    },
    onError(rev, error) {
      const ev = rev as unknown as H3Event;
      console.error("[oauth:oidc]", error);
      return oauthFailure(ev, "Sign-in failed. Try again.");
    },
  })(event as never);
});
