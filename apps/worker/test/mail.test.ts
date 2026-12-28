import { randomBytes } from "node:crypto";
import tls from "node:tls";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { composeTestEmail } from "@flawtrail/core";
import { MailError, emailProblem, encryptSecret, openMail, type MailSettings } from "@flawtrail/db";
import { certificate, mailServer, textOf } from "./mail-server";

// The conversation with a mail server, against a stand-in on this machine.

process.env.SECRETS_KEY ||= "only-for-this-test-0123456789abcdef";
process.env.NUXT_PUBLIC_ORIGIN = "https://reports.nordlys.example";

const mail = composeTestEmail({ app: "Reports", organisation: "Nordlys Energi", origin: "https://reports.nordlys.example", accent: "" });
let server: Awaited<ReturnType<typeof mailServer>>;
const start = async (opts?: Parameters<typeof mailServer>[0]) => (server = await mailServer(opts));
const settings = (over: Partial<MailSettings> = {}): MailSettings => ({ emailEnabled: true, smtpHost: "127.0.0.1", smtpPort: server.port, smtpSecurity: "none", smtpUser: "", smtpPassword: "", emailFrom: "pentest@nordlys.example", ...over });
async function send(over: Partial<MailSettings> = {}, to = "maria@nordlys.example", app = "Reports") {
  const connection = await openMail(settings(over), app);
  try {
    await connection.send(to, mail);
  } finally {
    connection.close();
  }
}
const failure = (p: Promise<unknown>) => p.then(() => Promise.reject(new Error("It went out.")), (e: unknown) => (e instanceof MailError ? e : Promise.reject(e)));

afterEach(() => server?.close());

const trusted = certificate();
beforeAll(() => tls.setDefaultCACertificates([...tls.getCACertificates("default"), trusted.cert]));
const secret = () => ({ smtpUser: "robot", smtpPassword: encryptSecret("pass word") });

describe("sending", () => {
  it("hands over text and HTML that nothing answers by itself", async () => {
    await start();
    await send();
    const [m] = server.received;
    expect(m).toMatchObject({ from: "pentest@nordlys.example", to: ["maria@nordlys.example"], encrypted: false });
    expect(m!.data).toMatch(/^From: Reports <pentest@nordlys\.example>\r$/m);
    expect(m!.data).toMatch(/^To: maria@nordlys\.example\r$/m);
    expect(m!.data).toMatch(/^Auto-Submitted: auto-generated\r$/m);
    expect(m!.data).toMatch(/^Content-Type: multipart\/alternative/m);
    expect(textOf(m!.data)).toContain("This is a test.");
    expect(server.commands[0]).toBe("EHLO reports.nordlys.example");
  });

  it("lets no name or address add a header or a receiver", async () => {
    await start();
    await send({}, "maria@nordlys.example", 'Reports"\r\nBcc: all@evil.example\r\n\r\n<b>');
    expect(server.received[0]!.to).toEqual(["maria@nordlys.example"]);
    expect(server.received[0]!.data).not.toMatch(/^Bcc/im);
    await failure(send({}, "maria@nordlys.example>\r\nRCPT TO:<all@evil.example"));
    expect(server.received).toHaveLength(1);
    expect(server.commands.join("\n")).not.toContain("all@evil.example");
  });

  it("signs in over STARTTLS and over TLS", async () => {
    for (const mode of ["starttls", "tls"] as const) {
      await start({ mode, cert: trusted });
      await send({ smtpSecurity: mode, ...secret() });
      expect(server.received[0]).toMatchObject({ encrypted: true, user: "robot", password: "pass word" });
      await server.close();
    }
  });
});

describe("encryption", () => {
  it("doesn't go on without STARTTLS when that was chosen", async () => {
    await start({ mode: "plain" });
    const e = await failure(send({ smtpSecurity: "starttls", ...secret() }));
    expect(e.message).toBe("The mail server doesn't offer STARTTLS on this port.");
    expect(e.outcome).toBe("retry");
    expect(server.commands.some((c) => /AUTH|MAIL/.test(c))).toBe(false);
  });

  it.each([
    ["one it doesn't trust", certificate(), "The mail server's certificate isn't from an authority this server trusts."],
    ["one that has ended", certificate({ days: -1 }), /certificate (has expired|isn't from an authority)/],
  ])("refuses %s", async (_, cert, words) => {
    for (const mode of ["starttls", "tls"] as const) {
      await start({ mode, cert });
      const e = await failure(send({ smtpSecurity: mode, ...secret() }));
      expect(e.message).toMatch(words);
      expect(server.commands.some((c) => /AUTH|MAIL/.test(c))).toBe(false);
      await server.close();
    }
  });

  it("refuses a trusted certificate for another address", async () => {
    const other = certificate({ ip: "10.0.0.1" });
    const before = tls.getCACertificates("default");
    tls.setDefaultCACertificates([...before, other.cert]);
    try {
      await start({ mode: "tls", cert: other });
      expect((await failure(send({ smtpSecurity: "tls" }))).message).toBe("The mail server's certificate is for another name.");
    } finally {
      tls.setDefaultCACertificates(before);
    }
  });
});

describe("what went wrong, in our own words", () => {
  const said = (answers: Record<string, string | null>) => (command: string) => Object.entries(answers).find(([start]) => command.startsWith(start) && (start || !command))?.[1];

  it.each([
    ["AUTH", "535 5.7.8 robot@10.1.2.3 bad password", "The mail server refused the user name or password (535).", "retry"],
    ["MAIL", "550 relay-7.internal says no", "The mail server refused the sender address (550).", "retry"],
    ["RCPT", "550 no such user at relay-7.internal", "The mail server refused the recipient's address (550).", "refused"],
    ["RCPT", "451 come back later", "The mail server refused the recipient's address (451).", "retry"],
    [".", "554 looks like spam to relay-7.internal", "The mail server refused the email (554).", "refused"],
    [".", "452 full", "The mail server refused the email (452).", "retry"],
    [".", null, "The connection broke while it was being sent. It may have arrived.", "unknown"],
    ["RCPT", null, "The connection to the mail server was lost.", "retry"],
  ])("%s → %s", async (command, answer, words, outcome) => {
    await start({ answer: said({ [command]: answer }) });
    const e = await failure(send(secret()));
    expect(e.message).toBe(words);
    expect(e.outcome).toBe(outcome);
    expect(server.received).toHaveLength(0);
  });

  it("nobody there", async () => {
    await start();
    const { port } = server;
    await server.close();
    expect((await failure(send({ smtpPort: port }))).message).toBe("The mail server refuses connections on this port.");
  });

  it("a password that can't be read any more", async () => {
    await start();
    expect((await failure(send({ smtpUser: "robot", smtpPassword: `enc:v1:${randomBytes(48).toString("base64url")}` }))).message).toContain("SECRETS_KEY changed");
    expect(server.commands).toEqual([]);
  });
});

describe("whether email can be on", () => {
  it("needs an address for the links, a server and somebody to send as", async () => {
    await start();
    expect(emailProblem(settings())).toBeNull();
    expect(emailProblem(settings({ smtpHost: "" }))).toContain("mail server");
    expect(emailProblem(settings({ emailFrom: "" }))).toContain("address emails come from");
    expect(emailProblem(settings({ smtpUser: "robot" }))).toContain("password");
    for (const origin of ["", "reports.nordlys.example", "javascript:alert(1)"]) {
      process.env.NUXT_PUBLIC_ORIGIN = origin;
      expect(emailProblem(settings())).toContain("NUXT_PUBLIC_ORIGIN");
    }
    process.env.NUXT_PUBLIC_ORIGIN = "https://reports.nordlys.example";
  });
});
