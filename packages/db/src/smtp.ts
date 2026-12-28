import { isIP } from "node:net";
import { Readable } from "node:stream";
import MailComposer from "nodemailer/lib/mail-composer";
import SMTPConnection from "nodemailer/lib/smtp-connection";
import type { EmailText, SmtpSecurity } from "@flawtrail/core";
import type { OrgSettings } from "./generated/client";
import { publicOrigin } from "./origin";
import { decryptSecret } from "./secrets";

// Talking to the organisation's mail server. What it answers stays here: it can
// carry addresses and host names, so people only see our own words and the
// three-digit code.

/** Long enough for a server that checks things first, short enough for a person who waits for a test. */
const TIMEOUT_MS = 20_000;

/** Why an email didn't go out, in words that are safe to keep and show. */
export class MailError extends Error {
  constructor(
    message: string,
    /** refused: trying again won't help. unknown: it may have arrived after all. */
    readonly outcome: "retry" | "refused" | "unknown" = "retry",
  ) {
    super(message);
  }
}

export type MailSettings = Pick<OrgSettings, "emailEnabled" | "smtpHost" | "smtpPort" | "smtpSecurity" | "smtpUser" | "smtpPassword" | "emailFrom">;

/** Why email can't be on with these settings; null when it can. */
export function emailProblem(s: MailSettings): string | null {
  if (!publicOrigin()) return "NUXT_PUBLIC_ORIGIN isn't set to the address people open this at, so the links in an email would lead nowhere.";
  if (!s.smtpHost) return "Fill in the mail server.";
  if (!s.emailFrom) return "Fill in the address emails come from.";
  if (s.smtpUser && !s.smtpPassword) return "Fill in the password of the mail server.";
  return null;
}

interface SmtpFailure extends Error {
  code?: string;
  originalCode?: string;
  command?: string;
  responseCode?: number;
}

const UNTRUSTED = new Set(["DEPTH_ZERO_SELF_SIGNED_CERT", "SELF_SIGNED_CERT_IN_CHAIN", "UNABLE_TO_VERIFY_LEAF_SIGNATURE", "UNABLE_TO_GET_ISSUER_CERT", "UNABLE_TO_GET_ISSUER_CERT_LOCALLY", "CERT_UNTRUSTED"]);

function inWords(e: SmtpFailure, security: string): string {
  const cause = e.originalCode ?? (e.cause as { code?: string } | undefined)?.code ?? "";
  const answered = e.responseCode ? ` (${e.responseCode})` : "";
  if (cause === "ERR_TLS_CERT_ALTNAME_INVALID" || /altnames/.test(e.message)) return "The mail server's certificate is for another name.";
  if (cause === "CERT_HAS_EXPIRED" || /certificate has expired/.test(e.message)) return "The mail server's certificate has expired.";
  if (UNTRUSTED.has(cause) || /self.signed certificate|unable to (verify|get)/.test(e.message)) return "The mail server's certificate isn't from an authority this server trusts.";
  if ((e.command === "STARTTLS" && e.responseCode) || (security === "starttls" && e.command === "EHLO")) return "The mail server doesn't offer STARTTLS on this port.";
  if (e.code === "EDNS") return "The mail server's name can't be found.";
  if (e.code === "EAUTH") return e.responseCode ? `The mail server refused the user name or password${answered}.` : "The mail server doesn't support this sign-in method.";
  if (e.command === "MAIL FROM") return `The mail server refused the sender address${answered}.`;
  if (e.command === "RCPT TO") return `The mail server refused the recipient's address${answered}.`;
  if (e.responseCode) return `The mail server refused the email${answered}.`;
  if (/^ERR_SSL|EPROTO/.test(cause) || e.code === "ETLS") return "The mail server doesn't support TLS on this port. Check the port and the encryption.";
  if (cause === "ECONNREFUSED") return "The mail server refuses connections on this port.";
  if (e.code === "ETIMEDOUT" || cause === "ETIMEDOUT") return "The mail server didn't answer in time. Check the port and the encryption.";
  return "The connection to the mail server was lost.";
}

export interface MailConnection {
  send(to: string, mail: EmailText): Promise<void>;
  close(): void;
}

/** Connects and signs in, so whatever is wrong with the settings shows before anything is sent. */
export async function openMail(s: MailSettings, app: string): Promise<MailConnection> {
  const host = new URL(publicOrigin() ?? "http://localhost").hostname;
  const connection = new SMTPConnection({
    host: s.smtpHost,
    port: s.smtpPort,
    secure: s.smtpSecurity === ("tls" satisfies SmtpSecurity),
    // Anything that isn't plainly turned off is required: never encrypted only if the server feels like it.
    requireTLS: s.smtpSecurity !== ("none" satisfies SmtpSecurity),
    ignoreTLS: s.smtpSecurity === ("none" satisfies SmtpSecurity),
    name: isIP(host) ? `[${host}]` : host,
    tls: { rejectUnauthorized: true, minVersion: "TLSv1.2" },
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS,
    dnsTimeout: TIMEOUT_MS,
  });
  // A failure reaches either the callback of the step or this event; both end the step.
  let broke: (e: Error) => void = () => undefined;
  connection.on("error", (e: Error) => broke(e));
  /** One step of the conversation, which may not take for ever however slowly the server drips. */
  const step = (run: (done: (e?: Error | null) => void) => void) =>
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => broke(Object.assign(new Error("Timeout"), { code: "ETIMEDOUT" })), 1.5 * TIMEOUT_MS);
      const settle = (e?: Error | null) => {
        clearTimeout(timer);
        if (e) reject(e);
        else resolve();
      };
      broke = settle;
      run(settle);
    });

  let password = "";
  if (s.smtpUser) {
    try {
      password = decryptSecret(s.smtpPassword);
    } catch {
      throw new MailError("The saved password can't be read any more, because SECRETS_KEY changed. Enter it again.");
    }
  }
  try {
    await step((done) => connection.connect(done));
    if (password) await step((done) => connection.login({ user: s.smtpUser, pass: password }, done));
  } catch (e) {
    connection.close();
    throw new MailError(inWords(e as SmtpFailure, s.smtpSecurity));
  }

  return {
    async send(to, mail) {
      const message = await new MailComposer({
        from: { name: app, address: s.emailFrom },
        to: { name: "", address: to },
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        // So that nobody's holiday reply answers it.
        headers: { "Auto-Submitted": "auto-generated" },
        disableFileAccess: true,
        disableUrlAccess: true,
      })
        .compile()
        .build();
      // Read only once the server accepted the sender and the receiver. A line
      // that drops before that means nothing was sent; after it, nobody knows.
      let handedOver = false;
      const content = Readable.from(
        (function* () {
          handedOver = true;
          yield message;
        })(),
      );
      try {
        await step((done) => connection.send({ from: s.emailFrom, to: [to] }, content, done));
      } catch (e) {
        const { responseCode, command } = e as SmtpFailure;
        // An answer is a clear no. For good, unless it is about the sender: that is a setting somebody can put right.
        if (responseCode) throw new MailError(inWords(e as SmtpFailure, s.smtpSecurity), responseCode >= 500 && command !== "MAIL FROM" ? "refused" : "retry");
        connection.close();
        if (handedOver) throw new MailError("The connection broke while it was being sent. It may have arrived.", "unknown");
        throw new MailError(inWords(e as SmtpFailure, s.smtpSecurity));
      }
    },
    close: () => connection.quit(),
  };
}
