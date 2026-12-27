import { describe, expect, it } from "vitest";
import { withoutSecretColumns, withoutSecrets } from "../src/secrets.ts";

const GONE = "[left out]";

describe("leaving out secrets", () => {
  it.each([
    ["password=Winter-1&user=ada", `password=${GONE}&user=ada`],
    [`{"db_password": "a b c", "port": 1}`, `{"db_password": ${GONE}, "port": 1}`],
    ["DB_PASSWORD='x y'", `DB_PASSWORD=${GONE}`],
    ["user=ada&pass=abc", `user=ada&pass=${GONE}`],
    ["<Password>x</Password>", `<Password>${GONE}</Password>`],
    ["Default account found (ID 'admin', PW 'admin').", `Default account found (ID 'admin', PW ${GONE}).`],
    ["Authorization: Bearer abc.def\nHost: a.example", `Authorization: Bearer ${GONE}\nHost: a.example`],
    ["X-Api-Key: abc123", `X-Api-Key: ${GONE}`],
    ["Cookie: a=1; b=2==", `Cookie: a=${GONE}; b=${GONE}`],
    ["Set-Cookie: session=abc; Path=/; Secure", `Set-Cookie: session=${GONE}; Path=/; Secure`],
    ["https://ada:x1@files.example/a", `https://ada:${GONE}@files.example/a`],
    ["key AKIAIOSFODNN7EXAMPLE", `key AKIAIOSF${GONE}`],
    ["-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----\nmore", "[private key left out]\nmore"],
    ["-----BEGIN PRIVATE KEY-----\nabc", "[private key left out]"],
    [`Content-Disposition: form-data; name="password"\n\nabc\n--x`, `Content-Disposition: form-data; name="password"\n\n${GONE}\n--x`],
    [`ada:500:${"a".repeat(32)}:${"b".repeat(32)}:::`, "ada:500:[password hash left out]:::"],
  ])("%s", (text, expected) => {
    expect(withoutSecrets(text)).toBe(expected);
    expect(withoutSecrets(expected)).toBe(expected);
  });

  it.each([
    "Last change of the Kerberos password: 1460 day(s) ago",
    "Password: none",
    "password policy: 8 characters",
    "Minimum password length = 8",
    "The password is never changed",
    "https://shop.example/a?b=c@d",
    "Set-Cookie without the flag Secure",
    "d41d8cd98f00b204e9800998ecf8427e",
  ])("keeps “%s”", (text) => expect(withoutSecrets(text)).toBe(text));

  it("is quick with text made to be slow", () => {
    const start = performance.now();
    for (const piece of ["password", "Authorization: ", "a:", `name="pass`, "http://a", "Cookie: =", "-----BEGIN PRIVATE KEY-----", "<password>", "eyJaaaaaaaaaaaa."]) withoutSecrets(piece.repeat(60_000 / piece.length));
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it("empties columns of passwords in a table", () => {
    expect(withoutSecretColumns("User\tPassword\tHost\nada\tx\ta\nbo\t\tb")).toBe(`User\tPassword\tHost\nada\t${GONE}\ta\nbo\t\tb`);
    expect(withoutSecretColumns("Cipher\tGrade\nRC4\tF")).toBe("Cipher\tGrade\nRC4\tF");
    expect(withoutSecretColumns("Password: a")).toBe("Password: a");
  });
});
