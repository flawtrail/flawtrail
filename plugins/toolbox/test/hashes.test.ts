import { describe, expect, it } from "vitest";
import { asText, hashcatText, identify } from "../src/hashes.ts";
import { stopwatch } from "../../../packages/core/test/worked";

const one = (line: string) => identify(line).found[0]!;
const modes = (line: string) => one(line).types.map((t) => t.hashcat);

// From https://hashcat.net/wiki/doku.php?id=example_hashes, with the mode they are for.
// Long ones are cut after the part that says what they are.
const EXAMPLES: [mode: number, hash: string][] = [
  [0, "8743b52063cd84097a65d1633f5c74f5"],
  [10, "3d83c8e717ff0e7ecfe187f088d69954:343141"],
  [11, "19e0e8d91c722e7091ca7a6a6fb0f4fa:54718031842521651757785603028777"],
  [12, "93a8cf6a7d43e3b5bcd2dc6abb3e02c6:27032153220030464358344758762807"],
  [100, "b89eaac7e61417341b710b727768294d0e6a277b"],
  [101, "{SHA}uJ6qx+YUFzQbcQtyd2gpTQ5qJ3s="],
  [110, "848952984db93bdd2d0151d4ecca6ea44fcf49e3:30007548152"],
  [111, "{SSHA}FLzWcQqyle6Mo7NvrwXCMAmRzXQxNjYxMTYzNw=="],
  [112, "63ec5f6113843f5d229e2d49c068d983a9670d02:57677783202322766743"],
  [122, "86586886b8bd3c379d2e176243a7225e6aae969d293fe9a9"],
  [124, "sha1$fe76b$02d5916550edf7fc8c886f044887f4b1abf9b013"],
  [131, "0x0100778883860000000000000000000000000000000000000000eda3604e067a06f2732b05b9cb90b8a710996939"],
  [132, "0x010045083578bf13a6e30ca29c40e540813772754d54a5ffd325"],
  [200, "7196759210defdc0"],
  [300, "fcf7c1b8749cf99d88e5f34271d636178fb5d130"],
  [400, "$P$946647711V1klyitUYhtB8Yw5DMA/w."],
  [500, "$1$38652870$DUjsu4TTlTsOe/xxZ05uf/"],
  [900, "afe04867ec7a3845145579a95f72eca7"],
  [1000, "b4b9b02e6f09a9bd760f388b67351e2b"],
  [1100, "c896b3c6963e03c86ade3a38370bbb09:54161084332"],
  [1300, "e4fa1555ad877bf0ec455483371867200eee89550a93eff2f95a6198"],
  [1400, "127e6fbfe24a750e72930c220a8e138275656b8e5d8f48a98c3c92df2caba935"],
  [1410, "5bb7456f43e3610363f68ad6de82b8b96f3fc9ad24e9d1f1f8d8bd89638db7c0:12480864321"],
  [1411, "{SSHA256}L5Wk0zPY2lmoR5pH20zngq37KkxFwgTquEhx95rxfVk3Ng=="],
  [1500, "24leDr0hHfb3A"],
  [1600, "$apr1$62722340$zGjeAwVP2KwY6MtumUI1N/"],
  [1700, "82a9dda829eb7f8ffe9fbe49e45d47d2dad9664fbb7adf72492e3c81ebd3e29134d9bc12212bf83c6840f10e8246b9db54a4859b7ccd0123d86e5872c1e5082f"],
  [1711, "{SSHA512}Bz8w5q6qEtB1Nnc8b1jfTvTXVTwohWag33oghQGOtLChnkZTw/cuJaHQlLJEI3AWKZGCRyLA6Phujdxo+is7AjA2MDcyNjY1Mg=="],
  [1731, "0x02003788006711b2e74e7d8cb4be96b1d187c962c5591a02d5a6ae81b3a4a094b26b7877958b26733e45016d929a756ed30d5a0ee65d3ce1970f9b7bf946e705c595f07625b1"],
  [1800, "$6$72820166$U4DVzpcYxgw7MVVDGGvB2/H5lRistD5.Ah4upwENR5UtffLR4X4SxSzfREv8z6wVl0jRFX40/KnYVvK4829kD1"],
  [2100, "$DCC2$10240#6848#e2829c8af2232fa53797e2f0e35e4626"],
  [2400, "dRRVnUmUHXOTt9nk"],
  [2410, "YjDBNr.A0AN7DA8s:4684"],
  [2612, "$PHPS$30353031383437363132$f02b0b2f25e5754edb04522c346ba243"],
  [3000, "299bd128c1101fd6"],
  [3100, "792FCB0AE31D8489:7284616727"],
  [3200, "$2a$05$MBCzKhG1KhezLh.0LRa0Kuw12nLJtpHy6DIaU.JAnqJUDYspHC.Ou"],
  [3300, "$md5,rounds=904$4ol8A9yh$$DrANxVf9omze48HtDkwHQ0"],
  [3711, "$B$2152187716$8c8b39c3602b194eeeb6cac78eea2742"],
  [5500, "::5V4T:ada06359242920a500000000000000000000000000000000:0556d5297b5daa70eaffde82ef99293a3f3bb59b7c9704ea:9c23f6c094853920"],
  [5600, "0UL5G37JOI0SX::6VB1IS0KA74:ebe1afa18b7fbfa6:aab8bf8675658dd2a939458a1077ba08:010100000000000031c8aa092510945398b9f7b7dde1a9fb00000000f7876f2b04b700"],
  [5700, "2btjjy78REtmYkkW0csHUbJZOstRXoWdX1mGrmmfeHI"],
  [6000, "012cb9b334ec1aeb71a9c8ce85586082467f7eb6"],
  [6300, "{smd5}17800721$WkGka7tXcrfpUQS6WOQyw/"],
  [6400, "{ssha256}06$2715084824104660$1s/s4RZWEcvZ5VuWPXWGUfwSoG07eVSVce8F6ANJ.g4"],
  [7000, "AK1FCIhM0IUIQVFJgcDFwLCMi7GppdwtRzMyDpFOFxdpH8="],
  [7100, "$ml$1024$2484380731132131624506271467162123576077004878124365203837706482$89a3a979"],
  [7200, "grub.pbkdf2.sha512.1024.0351050780500375632572184802056123545607318824105187608241606810.aac26b18"],
  [7400, "$5$7777657035274252$XftMj84MW.New1/ViLY5V4CM4Y7EBvfETaZsCW9vcJ8"],
  [7401, "$mysql$A$005*F9CC98CE08892924F50A213B6BC571A2C11778C5*625479393559393965414D45316477456B484F41316E64484742577A2E3162785353526B7554584647562F"],
  [7500, "$krb5pa$23$user$realm$salt$5cbb0c882a2b26956e81644edbdb746326f4f5f0e947144fb3095dffe4b4b03e854fc1d631323632303"],
  [7900, "$S$C20340258nzjDWpoQthrdNTR02f0pmev0K/5/Nx80WSkOQcPEQRh"],
  [8000, "0xc0071808773188715731b69bd4e310b4129913aaf657356c5bdf3c46f249ed42477b5c74af6eaac4d15a"],
  [8900, "SCRYPT:16384:8:1:OTEyNzU0ODg=:Cc8SPjRH1hFQhuIPCdF51uNGtJ2aOY/isuoMlMUsJ8c="],
  [9200, "$8$84486783037343$pYNyVrtyMalQrZLxRi7ZLQS1Fl.jkYCgASUi5P8JNb2"],
  [9300, "$9$87023684531115$phio0TBQwaO7KZ8toQFyGFyDvyOzidaypRWN0uKX0hU"],
  [10000, "pbkdf2_sha256$10000$1135411628$bFYX62rfJobJ07VwrUMXfuffLfj2RDM2G6/BrTrUWkE="],
  [10800, "07371af1ca1fca7c6941d2399f3610f1e392c56c6d73fddffe38f18c430a2817028dae1ef09ac683b62148a2c8757f42"],
  [10900, "sha256:1000:NjI3MDM3:vVfavLQL9ZWjg8BUMq6/FB8FtpkIGWYk"],
  [11100, "$postgres$postgres*74402844*4e7fabaaf34d780c4a5822d28ee1c83e"],
  [11200, "$mysqlna$2576670568531371763643101056213751754328*5e4be686a3149a12847caa9898247dcc05739601"],
  [11900, "md5:1000:NjAxMDY4MQ==:a00DtIW9hP9voC85fmEA5uVhgdDx67nSPSm9yADHjkI="],
  [12000, "sha1:1000:MTYwNTM4MDU4Mzc4MzA=:aGghFQBtQ8+WVlMk5GEaMw=="],
  [12001, "{PKCS5S2}NTczNTY0NDY2NjQyNzU1Mx8gGiRGobaZYwumctGHbn2ZOHB8LkwzH+Z1gkWfy1zD"],
  [12100, "sha512:1000:NzY2:DNWohLbdIWIt4Npk9gpTvA=="],
  [12300, "8F75FBD166AFDB6D7587DAB89C2F15672AAC031C5B0B5E65C0835FB130555F6FF4E0E5764976755558112246FFF306450C22F6B7746B9E9831ED97B373992F9157436180438417080374881414745255"],
  [12400, "_GW..8841inaTltazRsQ"],
  [12800, "v1;PPH1_MD4,54188415275183448824,100,55b530f052a9af79a7ba9c466dddcb8b116f8babf6c3873a51a3898fb008e123"],
  [13100, "$krb5tgs$23$*user$realm$test/spn*$b548e10f5694ae018d7ad63c257af7dc$35e8e45658860bc31a859b41a08989265f4ef8afd75652ab4d7a30ef151bf6350d879ae189a8cb769e01fa573c631523"],
  [15100, "$sha1$20000$75552156$HhYMDdaEHiK3eMIzTldOFPnw.s2Q"],
  [16500, "eyJhbGciOiJIUzI1NiJ9.eyIzNDM2MzQyMCI6NTc2ODc1NDd9.f1nXZ3V_Hrr6ee-AFCTLaHRnrkiKmio2t3JqwL32guY"],
  [17400, "d60fcf6585da4e17224f58858970f0ed5ab042c3916b76b0b828e62eaf636cbd"],
  [17600, "7c2dc1d743735d4e069f3bda85b1b7e9172033dfdd8cd599ca094ef8570f3930c3f2c0b7afc8d6152ce4eaad6057a2ff22e71934b3a3dd0fb55a7fc84a53144e"],
  [17800, "203f88777f18bb4ee1226627b547808f38d90d3e106262b5de9ca943b57137b6"],
  [18200, "$krb5asrep$23$user@domain.com:3e156ada591263b8aab0965f5aebd837$007497cb51b6c8116d6407a782ea0e1c5402b17db7afa6b05a6d30ed164a9933c754d720e279c6c573679bd27128fe77e5fea1f7233"],
  [19600, "$krb5tgs$17$srv_http$synacktiv.local$849e31b3db1c1f203fa20b85$948690f5875125348286ad3346d27b43eaabc71896b620c16de7ddcdbd561628c650c508856a3f574261948b6db4b48332d30536e978"],
  [19700, "$krb5tgs$18$srv_http$synacktiv.local$16ce51f6eba20c8ee534ff8a$57d07b23643a516834795f0c010da8f549b7e65063e5a367ca9240f9b800adad1734df7e7d5dd8307e785de4f40aacf901df41aa6ce6"],
  [20200, "$pbkdf2-sha512$25000$LyWE0HrP2RsjZCxlDGFMKQ$1vC5Ohk2mCS9b6akqsEfgeb4l74SF8XjH.SljXf3dMLHdlY1GK9ojcCKts6/asR4aPqBmk74nCDddU3tvSCJvw"],
  [20300, "$pbkdf2-sha256$29000$x9h7j/Ge8x6DMEao1VqrdQ$kra3R1wEnY8mPdDWOpTqOTINaAmZvRMcYd8u5OBQP9A"],
  [20400, "$pbkdf2$131000$r5WythYixPgfQ2jt3buXcg$8Kdr.QQEOaZIXNOrrru36I/.6Po"],
  [22000, "WPA*01*4d4fe7aac3a2cecab195321ceb99a7d0*fc690c158264*f4747f87f9f4*686173686361742d6573736964***"],
  [24100, "$mongodb-scram$*0*dXNlcg==*10000*4p+f1tKpK18hQqrVr0UGOw==*Jv9lrpUQ2bVg2ZkXvRm2rppsqNw="],
  [24200, "$mongodb-scram$*1*dXNlcg==*15000*qYaA1K1ZZSSpWfY+yqShlcTn0XVcrNipxiYCLQ==*QWVry9aTS/JW+y5CWCBr8lcEH9Kr/D4je60ncooPer8="],
  [26300, "SH2lpcpFXM5QRlWYwY5vL9+5svfYyb+c79qENpxEoB3NtZpVxKwHjuq/9TH88U="],
  [28600, "SCRAM-SHA-256$4096:IKfxzJ8Nq4PkLJCfgKcPmA==$iRw3qwTp18uaBnsTOEExbtgWdKeBMbSSnZvqD4sdqLQ=:hPciC1CcnBna3szR8Mf3MVc8t0W7QPbIHoMMrh4zRV0="],
  [28800, "$krb5db$17$test$TEST.LOCAL$1c41586d6c060071e08186ee214e725e"],
  [32100, "$krb5asrep$17$user$EXAMPLE.COM$a419c4030e555734b06c2629$c09a1421f96eb126c757a4b87830381f142477d9a85b2beb3093dbfd44f38ddb6016a479537fb7b36e046315869fe79187217971ff6a12c1e0"],
  [32200, "$krb5asrep$18$user$EXAMPLE.COM$aa4c494f520b27873a4de8f7$ebc9976a77f62e8ccca02d43d68bafcc66a81fcbb44a336b00ce401982f32975a5f9bcdc752643252185866685b0a30aaf50e449e392a5994e"],
  [34000, "$argon2id$v=19$m=65536,t=3,p=1$FBMjI4RJBhIykCgol1KEJA$2ky5GAdhT1kH4kIgPN/oERE3Taiy43vNN70a3HpiKQU"],
  [35100, "$sm3$KTTUB40dW4mRyRFd$ul2xLiIY3FJtbo8sv1R93sAYCkxQCH/6rmS1kD5vJYA"],
  [35500, "$wp$2y$10$lzlQrRRhLSjz486bA9CKHuZRPoKz4uviT251Sq/r5OzKUBbrXwnQW"],
  [36100, "$y$j9T$oJqQoBLMgF5$77xERSZazujSxPgj6nYmzH5r0O2HelZJUyfW.ta7vxD"],
  [36300, "$7$C6..../....nRiFmykMMn62$SxIhqyA0SkQFM1dimuhCTqWH4zlIFIvfF.1IzSL.Rb/"],
  [36601, "0x03004DB403DDD3A508F81058E6AD92A6A20E5C72A06AD0B00C0A733EAD6582BE2443AFA70C9516C2DFDC60EA927B40BD732D7763477484FC014435AAC4D57EA88237B39806C1"],
  [38200, "$14$ZeF0$Yh3cTZvrtSWBcT$6ImC5D6iNVvt4fwM14oDbj.Vd5KWkpl8WjUffnRdH5E"],
];

describe("hashcat's own examples", () => {
  it.each(EXAMPLES)("mode %i", (mode, hash) => {
    expect(one(hash).hash).toBe(hash);
    expect(modes(hash)).toContain(mode);
  });
  it("name one kind only when the start says which", () => {
    for (const [mode, hash] of EXAMPLES.filter(([mode, hash]) => /^[$({]|^0x|^SC|^v1|^WPA|^grub|^pbkdf2|::/.test(hash) && mode !== 3200)) expect(modes(hash), hash).toEqual([mode]);
  });
});

describe("when several kinds look the same", () => {
  it("says so, the most likely first", () => {
    const r = one("8743b52063cd84097a65d1633f5c74f5");
    expect(r.types.map((t) => t.name).slice(0, 2)).toEqual(["MD5", "NTLM"]);
    expect(r.types.slice(0, 2).map((t) => t.john)).toEqual(["Raw-MD5", "NT"]);
    expect(r.hint).toContain("MD5 and NTLM look exactly the same");
  });
  it("puts plain bcrypt before the kinds nobody has", () => {
    expect(modes("$2b$12$MBCzKhG1KhezLh.0LRa0Kuw12nLJtpHy6DIaU.JAnqJUDYspHC.Ou")[0]).toBe(3200);
  });
  it("gives the new number of hashcat 8 as well", () => {
    expect(one("$S$C20340258nzjDWpoQthrdNTR02f0pmev0K/5/Nx80WSkOQcPEQRh").types.map(hashcatText)).toEqual(["7900 (40020 in version 8)"]);
  });
});

describe("lines as they come out of files", () => {
  const SHA512 = "$6$72820166$U4DVzpcYxgw7MVVDGGvB2/H5lRistD5.Ah4upwENR5UtffLR4X4SxSzfREv8z6wVl0jRFX40/KnYVvK4829kD1";
  it("shadow", () => {
    expect(one(`ada:${SHA512}:19700:0:99999:7:::`)).toMatchObject({ hash: SHA512, types: [{ hashcat: 1800 }] });
    expect(one("ada:$y$j9T$oJqQoBLMgF5$77xERSZazujSxPgj6nYmzH5r0O2HelZJUyfW.ta7vxD:19700:0:99999:7:::").hash).toMatch(/ta7vxD$/);
    for (const locked of ["daemon:*:19700:0:99999:7:::", "ada:!:19700::::::", "ada:!!:19700::::::"]) expect(one(locked)).toMatchObject({ types: [], hint: expect.stringContaining("locked") });
  });
  it("htpasswd and LDAP", () => {
    expect(modes("ada:$apr1$62722340$zGjeAwVP2KwY6MtumUI1N/")).toEqual([1600]);
    expect(modes("ada:{SHA}uJ6qx+YUFzQbcQtyd2gpTQ5qJ3s=")).toEqual([101]);
    expect(modes(`{CRYPT}${SHA512}`)).toEqual([1800]);
  });
  it("secretsdump and pwdump", () => {
    const { found } = identify("nordlys.example.com\\ada:1105:aad3b435b51404eeaad3b435b51404ee:b4b9b02e6f09a9bd760f388b67351e2b:::\nGuest:501:aad3b435b51404eeaad3b435b51404ee:31d6cfe0d16ae931b73c59d7e0c089c0:::");
    expect(found.map((f) => f.types.map((t) => t.hashcat))).toEqual([[1000], [3000], [1000], [3000]]);
    expect(found.map((f) => f.hint)).toEqual(["", expect.stringContaining("no LM hash"), expect.stringContaining("empty password"), expect.stringContaining("no LM hash")]);
  });
  it("databases", () => {
    expect(modes("*FCF7C1B8749CF99D88E5F34271D636178FB5D130")).toEqual([300]);
    expect(modes("md593a8cf6a7d43e3b5bcd2dc6abb3e02c6")).toEqual([12]);
    expect(modes("S:63EC5F6113843F5D229E2D49C068D983A9670D0257677783202322766743;T:AB")).toEqual([112]);
  });
  it("NetNTLMv2 from a tool, with a name and a domain", () => {
    expect(modes("ada.l::NORDLYS:ebe1afa18b7fbfa6:aab8bf8675658dd2a939458a1077ba08:0101000000000000")).toEqual([5600]);
  });
});

describe("empty passwords", () => {
  it.each([["d41d8cd98f00b204e9800998ecf8427e", 0], ["31D6CFE0D16AE931B73C59D7E0C089C0", 1000], ["da39a3ee5e6b4b0d3255bfef95601890afd80709", 100], ["e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", 1400]])("%s", (hash, mode) => {
    expect(modes(hash)[0]).toBe(mode);
    expect(one(hash).hint).toContain("empty password");
  });
});

describe("what isn't a hash", () => {
  it.each(["hello world", "<img src=x onerror=alert(1)>", "8743b52063cd84097a65d1633f5c74f", "$6$short", "$2a$05$tooshort", "https://example.com/a", "\u202eabc", ":", ":::::::"])("%s gets an honest answer", (line) => {
    expect(one(line)).toMatchObject({ hash: line, types: [], hint: expect.stringContaining("No kind that we know fits") });
  });
  it("Cisco type 7 can simply be read", () => {
    expect(one("0822455D0A1606181C")).toMatchObject({ types: [{ name: "Cisco type 7", hashcat: undefined }], hint: expect.stringContaining("isn't a hash") });
  });
  it("ignores empty lines", () => {
    expect(identify(" \n\r\n\t\n")).toEqual({ found: [], left: 0 });
  });
});

it("stays quick on very long input", () => {
  const worked = stopwatch();
  for (const c of ["a", "0", "$", ":", "a:", "$1$", "eyJ.", "::", "\\"]) {
    for (const length of [19_999, 2_000_000]) identify(c.repeat(length / c.length));
    identify(Array(50).fill(c.repeat(19_000 / c.length)).join("\n"));
  }
  expect(identify("x\n".repeat(100_000))).toMatchObject({ left: 99_950 });
  expect(one("a".repeat(20_001)).hint).toContain("too long");
  expect(worked()).toBeLessThan(3000);
});

it("copies as text", () => {
  expect(asText(identify("$1$38652870$DUjsu4TTlTsOe/xxZ05uf/\nhello").found)).toBe("$1$38652870$DUjsu4TTlTsOe/xxZ05uf/\n  md5crypt (Unix, Cisco type 5): hashcat 500, John md5crypt\n\nhello\n  No kind that we know fits. Check that it is complete, and that no line break is in the middle.");
});
