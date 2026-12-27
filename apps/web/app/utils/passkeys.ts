import { type PublicKeyCredentialCreationOptionsJSON, type PublicKeyCredentialRequestOptionsJSON, startAuthentication, startRegistration, WebAuthnError } from "@simplewebauthn/browser";

/** Ask the browser for a new passkey and save it. The password confirms it's you, for people who have one. */
export async function addPasskey(input: { name: string; password: string }): Promise<void> {
  const optionsJSON = await $fetch<PublicKeyCredentialCreationOptionsJSON>("/api/account/passkeys/options", { method: "POST", body: { password: input.password } });
  const response = await startRegistration({ optionsJSON });
  await $fetch("/api/account/passkeys", { method: "POST", body: { name: input.name, response } });
}

export function passkeySignInOptions() {
  return $fetch<PublicKeyCredentialRequestOptionsJSON>("/api/auth/passkey/options", { method: "POST" });
}

/** Sign in with the passkey the person picks: in the browser's prompt, or in the email field's suggestions (autofill). */
export async function signInWithPasskey(optionsJSON: PublicKeyCredentialRequestOptionsJSON, useBrowserAutofill = false): Promise<void> {
  const response = await startAuthentication({ optionsJSON, useBrowserAutofill });
  await $fetch("/api/auth/passkey/verify", { method: "POST", body: response });
}

/** Whether the browser's own prompt failed or was closed, rather than our server refusing. */
export function isPasskeyPromptError(e: unknown): boolean {
  return e instanceof WebAuthnError || (e instanceof Error && e.name !== "FetchError");
}

/** What went wrong, for showing to people. */
export function passkeyError(e: unknown): string {
  if (e instanceof WebAuthnError) {
    if (e.code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED") return $t("account.passkeys.alreadyThere");
    if (e.code === "ERROR_AUTHENTICATOR_MISSING_USER_VERIFICATION_SUPPORT") return $t("account.passkeys.noVerification");
    if (e.code === "ERROR_AUTHENTICATOR_MISSING_DISCOVERABLE_CREDENTIAL_SUPPORT") return $t("account.passkeys.cantStore");
    if (e.code === "ERROR_INVALID_DOMAIN" || e.code === "ERROR_INVALID_RP_ID") return $t("account.passkeys.wrongAddress");
  }
  if (e instanceof Error && (e.name === "NotAllowedError" || e.name === "AbortError")) return $t("account.passkeys.closed");
  return errorMessage(e, $t("account.passkeys.failed"));
}
