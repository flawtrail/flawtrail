import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import net from "node:net";
import tls from "node:tls";

// A mail server for tests, on this machine only: it speaks just enough SMTP to
// take an email, and does what a test wants to see go wrong.

export interface Received {
  from: string;
  to: string[];
  data: string;
  user: string;
  password: string;
  encrypted: boolean;
}
interface Options {
  /** starttls offers the switch, tls starts encrypted. Without a certificate neither is there. */
  mode?: "plain" | "starttls" | "tls";
  cert?: { key: string; cert: string };
  /** Asked for every command and for the end of the message ("."): another answer, or null to hang up. */
  answer?: (command: string) => string | null | undefined;
}

export async function mailServer(opts: Options = {}) {
  const received: Received[] = [];
  const commands: string[] = [];
  const sockets = new Set<net.Socket>();

  function talk(first: net.Socket, encrypted: boolean, greet: boolean) {
    let socket = first;
    sockets.add(socket);
    socket.on("error", () => undefined);
    socket.on("close", () => sockets.delete(socket));
    const mail: Received = { from: "", to: [], data: "", user: "", password: "", encrypted };
    let buffer = "";
    let inData = false;
    const say = (command: string, usual: string, then?: () => void) => {
      const other = opts.answer?.(command);
      if (other === null) return void socket.destroy();
      socket.write(`${other ?? usual}\r\n`);
      if (other === undefined) then?.();
    };
    const line = (text: string) => {
      if (inData) {
        if (text !== ".") return void (mail.data += `${text.replace(/^\./, "")}\r\n`);
        inData = false;
        return say(".", "250 taken", () => received.push({ ...mail }));
      }
      commands.push(text);
      const verb = text.split(" ")[0]!.toUpperCase();
      if (verb === "EHLO") return say(text, ["250-test", ...(opts.mode === "starttls" && !encrypted ? ["250-STARTTLS"] : []), "250 AUTH PLAIN"].join("\r\n"));
      if (verb === "STARTTLS") {
        return say(text, opts.mode === "starttls" ? "220 go" : "502 no", () => {
          if (opts.mode !== "starttls") return;
          socket.removeAllListeners("data");
          talk(new tls.TLSSocket(socket, { isServer: true, ...opts.cert }), true, false);
        });
      }
      if (verb === "AUTH") {
        const [, user = "", password = ""] = Buffer.from(text.split(" ")[2] ?? "", "base64").toString().split("\0");
        return say(text, "235 welcome", () => Object.assign(mail, { user, password }));
      }
      if (verb === "MAIL") return say(text, "250 ok", () => Object.assign(mail, { from: /<(.*?)>/.exec(text)![1], to: [], data: "" }));
      if (verb === "RCPT") return say(text, "250 ok", () => mail.to.push(/<(.*?)>/.exec(text)![1]!));
      if (verb === "DATA") return say(text, "354 go on", () => (inData = true));
      if (verb === "QUIT") return void socket.end("221 bye\r\n");
      return say(text, "250 ok");
    };
    socket.on("data", (chunk) => {
      buffer += chunk.toString("latin1");
      for (let i; (i = buffer.indexOf("\r\n")) >= 0; ) {
        const text = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        line(text);
      }
    });
    if (greet) say("", "220 test ready");
  }

  const server = opts.mode === "tls" ? tls.createServer({ ...opts.cert }, (s) => talk(s, true, true)) : net.createServer((s) => talk(s, false, true));
  server.on("tlsClientError", () => undefined);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  return {
    port: (server.address() as net.AddressInfo).port,
    received,
    commands,
    close: () =>
      new Promise<void>((done) => {
        for (const s of sockets) s.destroy();
        server.close(() => done());
      }),
  };
}

/** The readable text of an email, whichever way it was packed. */
export function textOf(data: string): string {
  const boundary = /boundary="?([^"\r\n]+)/i.exec(data)?.[1];
  const part = data.split(`\r\n--${boundary}\r\n`).find((p) => /^content-type: text\/plain/im.test(p)) ?? data;
  const [head = "", ...body] = part.split("\r\n\r\n");
  const raw = body.join("\r\n\r\n");
  if (/transfer-encoding: base64/i.test(head)) return Buffer.from(raw, "base64").toString("utf8");
  if (/transfer-encoding: quoted-printable/i.test(head)) return Buffer.from(raw.replace(/=\r\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))), "latin1").toString("utf8");
  return raw;
}

// A certificate signed by itself, put together byte by byte (DER) so that no
// key has to live in the repository and no other program is needed.
const der = (tag: number, ...parts: Uint8Array[]) => {
  const body = Buffer.concat(parts);
  const length = body.length < 128 ? [body.length] : body.length < 256 ? [0x81, body.length] : [0x82, body.length >> 8, body.length & 255];
  return Buffer.concat([Buffer.from([tag, ...length]), body]);
};
const oid = (hex: string) => der(0x06, Buffer.from(hex, "hex"));
const time = (d: Date) => der(0x17, Buffer.from(`${d.toISOString().replace(/[-:T]/g, "").slice(2, 14)}Z`));

/** `ip`: the address the certificate is for; `days`: until it ends, negative when it has. */
export function certificate({ ip = "127.0.0.1", days = 2 } = {}): { key: string; cert: string } {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const ecdsa = der(0x30, oid("2a8648ce3d040302"));
  // A name of its own, because trusted certificates are looked up by it.
  const name = der(0x30, der(0x31, der(0x30, oid("550403"), der(0x0c, Buffer.from(randomBytes(6).toString("hex"))))));
  const until = Date.now() + days * 86_400_000;
  const extensions = der(
    0x30,
    der(0x30, oid("551d13"), der(0x04, der(0x30, der(0x01, Buffer.from([255]))))),
    der(0x30, oid("551d11"), der(0x04, der(0x30, der(0x87, Buffer.from(ip.split(".").map(Number)))))),
  );
  const body = der(
    0x30,
    der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, Buffer.concat([Buffer.from([1]), randomBytes(8)])),
    ecdsa,
    name,
    der(0x30, time(new Date(until - 5 * 86_400_000)), time(new Date(until))),
    name,
    publicKey.export({ type: "spki", format: "der" }),
    der(0xa3, extensions),
  );
  const whole = der(0x30, body, ecdsa, der(0x03, Buffer.from([0]), sign("sha256", body, privateKey)));
  return {
    key: privateKey.export({ type: "pkcs8", format: "pem" }) as string,
    cert: `-----BEGIN CERTIFICATE-----\n${whole.toString("base64").replace(/.{64}/g, "$&\n")}\n-----END CERTIFICATE-----\n`,
  };
}
