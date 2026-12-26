import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";

// A passkey in plain code, for sending the server answers no real browser
// would: another origin, missing flags, an old counter. ES256, no attestation.

const sha256 = (v: string | Buffer) => createHash("sha256").update(v).digest();

/** The little CBOR a passkey needs: integers, strings, bytes and maps. */
function cbor(v: number | string | Buffer | Map<number | string, unknown>): Buffer {
  const head = (major: number, n: number) => (n < 24 ? Buffer.from([(major << 5) | n]) : n < 256 ? Buffer.from([(major << 5) | 24, n]) : Buffer.from([(major << 5) | 25, n >> 8, n & 255]));
  if (typeof v === "number") return v < 0 ? head(1, -1 - v) : head(0, v);
  if (typeof v === "string") return Buffer.concat([head(3, Buffer.byteLength(v)), Buffer.from(v)]);
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  return Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x as never)])]);
}

export interface Tamper {
  origin?: string;
  rpId?: string;
  /** The person confirmed with a PIN, fingerprint or face. */
  userVerified?: boolean;
  counter?: number;
  userId?: string;
}

export class SoftPasskey {
  readonly id = randomBytes(32).toString("base64url");
  private readonly privateKey: KeyObject;
  private readonly cose: Buffer;

  constructor(private readonly site: { rpId: string; origin: string }, readonly userId: string) {
    const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
    this.privateKey = pair.privateKey;
    const jwk = pair.publicKey.export({ format: "jwk" });
    this.cose = cbor(new Map<number, unknown>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x!, "base64url")], [-3, Buffer.from(jwk.y!, "base64url")]]));
  }

  private authData(t: Tamper, attested: Buffer | null): Buffer {
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(t.counter ?? 0);
    const flags = 0x01 | (t.userVerified === false ? 0 : 0x04) | (attested ? 0x40 : 0);
    return Buffer.concat([sha256(t.rpId ?? this.site.rpId), Buffer.from([flags]), counter, attested ?? Buffer.alloc(0)]);
  }

  private clientData(type: string, challenge: string, t: Tamper): Buffer {
    return Buffer.from(JSON.stringify({ type, challenge, origin: t.origin ?? this.site.origin, crossOrigin: false }));
  }

  register(challenge: string, t: Tamper = {}) {
    const id = Buffer.from(this.id, "base64url");
    const attested = Buffer.concat([Buffer.alloc(16), Buffer.from([0, id.length]), id, this.cose]);
    const attestationObject = cbor(new Map<string, unknown>([["fmt", "none"], ["attStmt", new Map()], ["authData", this.authData(t, attested)]]));
    return {
      id: this.id,
      rawId: this.id,
      type: "public-key" as const,
      response: { clientDataJSON: this.clientData("webauthn.create", challenge, t).toString("base64url"), attestationObject: attestationObject.toString("base64url"), transports: ["internal"] },
    };
  }

  signIn(challenge: string, t: Tamper = {}) {
    const authData = this.authData(t, null);
    const clientData = this.clientData("webauthn.get", challenge, t);
    return {
      id: this.id,
      rawId: this.id,
      type: "public-key" as const,
      response: {
        clientDataJSON: clientData.toString("base64url"),
        authenticatorData: authData.toString("base64url"),
        signature: sign("sha256", Buffer.concat([authData, sha256(clientData)]), this.privateKey).toString("base64url"),
        userHandle: Buffer.from(t.userId ?? this.userId).toString("base64url"),
      },
    };
  }
}
