// Whether a description looks like it has a password in it. Only the answer
// leaves this file, never the text.

/** The word for a password in a few languages, then a sign or a small word, then what may be one. */
const NAMED = /(?:^|[^\p{L}\p{N}])(?:password|passwd|passord|passwort|passw|pass|pwd|pword|pw|kennwort|lösenord|losenord|adgangskode|wachtwoord|mot de passe|contraseña|senha|salasana|hasło|heslo)(?:\s*(?:[:=]|->)\s*|\s+(?:is|er|är|ist|:|=)\s+|\s+)["'(]?(\S{5,64})/giu;
/** Letters together with digits or signs, as passwords have and words don't. */
const looks = (s: string) => /\p{L}/u.test(s) && /[\d!@#$%&*?+^~]/.test(s);
/** Tickets, articles, dates and addresses. */
const OTHER = /^(?:https?:|\\\\|(?:KB|CVE|INC|CHG|REQ|RFC|RITM|SR|TASK|CASE)[-_#:]?\d+$|\d{1,4}[-/.]\p{L}+[-/.]\d{2,4}$|v?\d+(?:\.\d+)+$|\S+@\S+\.\p{L}{2,}$)/iu;

export function looksLikePassword(description: string): boolean {
  for (const [, found] of description.slice(0, 2000).matchAll(NAMED)) {
    const token = found!.replace(/["').,;:]+$/, "");
    if (token.length >= 5 && looks(token) && !OTHER.test(token)) return true;
  }
  return false;
}
