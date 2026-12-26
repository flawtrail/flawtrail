import { generateAuthenticationOptions } from "@simplewebauthn/server";

// Start signing in with a passkey. No account is named: the browser offers the
// passkeys it has for this site.
export default defineEventHandler(async (event) => {
  await throttle(event, "passkey-options", { limit: 60, windowMs: 10 * 60_000, lockMs: 10 * 60_000 });
  const site = await requirePasskeySite(event);
  const options = await generateAuthenticationOptions({ rpID: site.rpId, userVerification: "required", timeout: CHALLENGE_TTL_MS });
  await issueChallenge(event, site, { purpose: "sign_in", challenge: options.challenge });
  return options;
});
