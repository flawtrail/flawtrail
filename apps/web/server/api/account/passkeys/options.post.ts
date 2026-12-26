import { generateRegistrationOptions } from "@simplewebauthn/server";
import { z } from "zod";

const body = z.object({ password: z.string().max(500).default("") });

// Start adding a passkey to your own account, after confirming it's you.
export default defineEventHandler(async (event) => {
  const me = await requireUser(event);
  await throttleKey(`passkey-add:${me.id}`, { limit: 20, windowMs: 10 * 60_000, lockMs: 10 * 60_000 });
  const site = await requirePasskeySite(event);
  const { password } = await readValid(event, body);
  await confirmIdentity(event, me, password);
  const existing = await prisma.passkey.findMany({ where: { userId: me.id }, select: { credentialId: true, transports: true } });
  if (existing.length >= PASSKEYS_MAX) throw createError({ statusCode: 409, statusMessage: `You can have ${PASSKEYS_MAX} passkeys. Remove one first.` });
  const options = await generateRegistrationOptions({
    rpName: useRuntimeConfig(event).public.appName,
    rpID: site.rpId,
    userID: new TextEncoder().encode(me.id),
    userName: me.email,
    userDisplayName: me.name,
    timeout: CHALLENGE_TTL_MS,
    attestationType: "none",
    supportedAlgorithmIDs: PASSKEY_ALGORITHMS,
    excludeCredentials: existing.map((p) => ({ id: p.credentialId, transports: p.transports })),
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
  });
  await issueChallenge(event, site, { purpose: "register", challenge: options.challenge, userId: me.id });
  return options;
});
