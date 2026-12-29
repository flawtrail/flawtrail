import { describe, expect, it } from "vitest";
import { LOG_FILE_MAX, LOG_TEXT, addressesIn, answerFrom, isAbout, plainOutput, readClock, readLogFile, secretsIn, timeIn, wallTime, withoutSecrets } from "../src";

describe("a time somewhere", () => {
  it("is a moment, in summer and winter", () => {
    expect(timeIn("Europe/Oslo", "2026-12-04T14:05")).toEqual({ at: new Date("2026-12-04T13:05:00Z"), again: null });
    expect(timeIn("Europe/Oslo", "2026-07-04 14:05:30")!.at).toEqual(new Date("2026-07-04T12:05:30Z"));
    expect(timeIn("UTC", "2026-12-04T14:05")!.at).toEqual(new Date("2026-12-04T14:05:00Z"));
    expect(timeIn("Asia/Kolkata", "2026-12-04T00:10")!.at).toEqual(new Date("2026-12-03T18:40:00Z"));
    expect(timeIn("Pacific/Auckland", "2026-12-04T00:10")!.at).toEqual(new Date("2026-12-03T11:10:00Z"));
  });
  it("comes twice when the clocks are set back, and not at all when they are set forward", () => {
    expect(timeIn("Europe/Oslo", "2026-10-25T02:30")).toEqual({ at: new Date("2026-10-25T00:30:00Z"), again: new Date("2026-10-25T01:30:00Z") });
    expect(timeIn("Europe/Oslo", "2026-03-29T02:30")).toBeNull();
    expect(timeIn("Europe/Oslo", "2026-03-29T03:30")!.at).toEqual(new Date("2026-03-29T01:30:00Z"));
  });
  it("is read the way people write it", () => {
    const asked = { "14:05": "14:05", "1405": "14:05", "905": "09:05", "9": "09:00", " 9.30 ": "09:30", "14h05": "14:05", "2:05 pm": "14:05", "2 p.m.": "14:00", "12am": "00:00", "12:30PM": "12:30", "00:00": "00:00" };
    for (const [text, clock] of Object.entries(asked)) expect(readClock(text), text).toBe(clock);
    for (const bad of ["", "24:00", "12:60", "9:5", "13 pm", "0 am", "noon", "14:05:30", "-1", "123456"]) expect(readClock(bad), bad).toBeNull();
  });
  it("isn't made up", () => {
    for (const bad of ["", "14:05", "2026-02-30T10:00", "2026-13-01T10:00", "2026-12-04T24:00", "2026-12-04T10:60", "x"]) expect(timeIn("UTC", bad), bad).toBeNull();
    expect(timeIn("Mars/Base", "2026-12-04T14:05")).toBeNull();
  });
  it("is shown again as the clocks there show it", () => {
    for (const [zone, wall] of [["Europe/Oslo", "2026-12-04T14:05"], ["America/New_York", "2026-07-04T23:59"], ["UTC", "2026-01-01T00:00"]] as const) expect(wallTime(zone, timeIn(zone, wall)!.at)).toBe(wall);
  });
});

describe("passwords in a command", () => {
  it.each([
    ["curl -H 'Authorization: Bearer abc.def' https://shop.example", "curl -H 'Authorization: Bearer …' https://shop.example", ["an Authorization header"]],
    ["curl -u admin:Hunter2 https://shop.example", "curl -u admin:… https://shop.example", ["a password"]],
    ["curl https://admin:Hunter2@shop.example/x", "curl https://admin:…@shop.example/x", ["a password"]],
    ["curl -b 'sid=9f8e7d; theme=dark' https://shop.example", "curl -b 'sid=…' https://shop.example", ["a cookie"]],
    ["nxc smb 10.0.4.0/24 -u svc -p 'Winter2026!' --shares", "nxc smb 10.0.4.0/24 -u svc -p '…' --shares", ["a password"]],
    ["nxc smb 10.0.4.5 -u svc -H 31d6cfe0d16ae931b73c59d7e0c089c0", "nxc smb 10.0.4.5 -u svc -H …", ["a password hash"]],
    ["mysql -h db.example -u root -pS3cret shop", "mysql -h db.example -u root -p… shop", ["a password"]],
    ["secretsdump.py corp/svc:Winter2026@10.0.4.5", "secretsdump.py corp/svc:…@10.0.4.5", ["a password"]],
    ["psexec.py -hashes aad3b435b51404eeaad3b435b51404ee:31d6cfe0d16ae931b73c59d7e0c089c0 corp/svc@10.0.4.5", "psexec.py -hashes … corp/svc@10.0.4.5", ["a password hash"]],
    ["sqlmap -u https://shop.example/?id=1 --password=abc123 --api-key k-123", "sqlmap -u https://shop.example/?id=1 --password=… --api-key …", ["a password", "a key"]],
    ["xfreerdp /u:svc /p:Winter2026 /v:10.0.4.5", "xfreerdp /u:svc /p:… /v:10.0.4.5", ["a password"]],
    ['{"username":"svc","password":"Winter2026","token":"t-12345"}', '{"username":"svc","password":"…","token":"…"}', ["a password", "a token"]],
    [String.raw`curl -d "{\"user\":\"svc\",\"password\": \"Winter2026\"}" https://shop.example`, String.raw`curl -d "{\"user\":\"svc\",\"password\": \"…\"}" https://shop.example`, ["a password"]],
    ["export DB_PASSWORD=Winter2026", "export DB_PASSWORD=…", ["a password"]],
    ["PGPASSWORD=Winter2026 psql -h db.example shop", "PGPASSWORD=… psql -h db.example shop", ["a password"]],
    ["SSHPASS=Winter2026 sshpass -e ssh svc@10.0.4.5", "SSHPASS=… sshpass -e ssh svc@10.0.4.5", ["a password"]],
    ["nxc smb 10.0.4.5 --password \"a cold winter\" --shares", "nxc smb 10.0.4.5 --password \"…\" --shares", ["a password"]],
    ["PGPASSWORD='a cold winter' psql --token='x y'", "PGPASSWORD='…' psql --token='…'", ["a token", "a password"]],
    ["GET /reset?token=8d7f6a&next=/ HTTP/1.1", "GET /reset?token=…&next=/ HTTP/1.1", ["a token"]],
    ["id eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl ok", "id … ok", ["a token"]],
    ["aws AKIAIOSFODNN7EXAMPLE", "aws …", ["a key"]],
    ["Set-Cookie: sid=9f8e7d; Path=/; HttpOnly", "Set-Cookie: sid=…; Path=/; HttpOnly", ["a cookie"]],
    ["Cookie: sid=9f8e7d; theme=dark", "Cookie: sid=…", ["a cookie"]],
  ])("are found in %s", (raw, text, found) => {
    expect(withoutSecrets(raw)).toEqual({ text, found });
    // Once taken out, there is nothing left to say.
    expect(withoutSecrets(text)).toEqual({ text, found: [] });
  });

  it.each([
    "nmap -p 80,443 -sV 10.0.4.0/24",
    "nmap -p- 10.0.4.5",
    "nxc smb 10.0.4.5 -p 445",
    "ffuf -w passwords.txt -u https://shop.example/FUZZ",
    "hydra -L users.txt -P passwords.txt ssh://10.0.4.5",
    "curl -H \"Authorization: Bearer $TOKEN\" https://shop.example",
    "Authorization: Bearer [removed]",
    "curl -u admin:$PASSWORD https://shop.example",
    "The password policy asks for 8 characters. Password: required",
    "Password:\nWelcome to the server",
    "ssh svc@10.0.4.5",
    "git clone https://git.example/token.git",
    "",
  ])("aren't seen in %j", (raw) => expect(withoutSecrets(raw)).toEqual({ text: raw, found: [] }));

  it("are named once for an entry", () => {
    expect(secretsIn({ command: "curl -u a:Hunter2 x", output: "password=Hunter2", tool: "password=x" })).toEqual(["a password"]);
    expect(secretsIn({ target: "https://shop.example" })).toEqual([]);
  });

  it("don't take long to look for", () => {
    const started = performance.now();
    for (const s of ["a".repeat(10_000), " ".repeat(10_000), "-p ".repeat(3000), "eyJ".repeat(3000), "://".repeat(3000), "-----BEGIN PRIVATE KEY-----".repeat(350), "cookie:".repeat(1400), "--password \"".repeat(900), "password=\"".repeat(1100), "a/b:".repeat(2500)]) withoutSecrets(`nxc ${s}`);
    expect(performance.now() - started).toBeLessThan(1500);
  });
});

describe("whether an entry is about an address", () => {
  it.each([
    ["10.20.3.0/24", "10.20.3.14", true],
    ["10.20.3.14", "10.20.0.0/16", true],
    ["10.20.4.0/24", "10.20.3.14", false],
    ["10.20.3.10-20", "10.20.3.14", true],
    ["10.20.3.10-10.20.3.12", "10.20.3.14", false],
    ["https://shop.example:8443/login?x=1", "shop.example", true],
    ["Shop.Example.", "shop.example", true],
    ["*.shop.example", "api.shop.example", true],
    ["*.shop.example", "shop.example", true],
    ["shop.example", "api.shop.example", false],
    ["shop.example", "notshop.example", false],
    ["api.shop.example, 10.20.3.14:22", "10.20.3.14", true],
    ["https://10.20.3.14/24", "10.20.3.99", false],
    ["2001:db8::1", "2001:db8:0:0::1", true],
    ["2001:db8::/32", "2001:db8:1::7", true],
    ["[2001:db8::7]:443", "2001:db8::7", true],
    ["::ffff:10.20.3.14", "10.20.3.14", true],
    ["10.20.3.14", "2001:db8::7", false],
    ["svc@bastion.example", "bastion.example", true],
    ["", "10.20.3.14", false],
  ])("%s, asked for %s: %s", (field, asked, yes) => expect(isAbout(field, addressesIn(asked))).toBe(yes));

  it("asks nothing when there is no address in the question", () => {
    expect(addressesIn("")).toEqual([]);
    expect(addressesIn("300.1.1.1/99")).toHaveLength(0);
    expect(isAbout("10.0.0.1", [])).toBe(false);
  });
});

describe("a log from elsewhere", () => {
  const now = new Date("2026-12-20T12:00:00Z");
  const read = (text: string, zone = "Europe/Oslo") => readLogFile(text, zone, now);

  it("takes no time over a first line made to be slow", () => {
    const started = performance.now();
    for (const s of ["- ", " _"]) read(`a${s.repeat(50_000)}a`);
    expect(performance.now() - started).toBeLessThan(1500);
  });

  it("comes in with the names other tools use", () => {
    const f = read(['Start Date,End Date,Source IP,Destination,Tool,User Context,Command,Description,Output,Result,Operator,Odd', '2026-12-04 14:05:10,2026-12-04 14:20:00,10.8.0.4,10.20.3.0/24,nmap,,nmap -sV 10.20.3.0/24,Port scan,"2 hosts, up",Two web servers,Jonas Berg,7'].join("\r\n"));
    expect(f).toMatchObject({ ignored: ["Odd"], problems: [], cut: 0, secrets: 0, more: false, unsure: false });
    expect(f.rows).toEqual([{ startedAt: new Date("2026-12-04T13:05:10Z"), endedAt: new Date("2026-12-04T13:20:00Z"), who: "Jonas Berg", tool: "nmap", command: "nmap -sV 10.20.3.0/24", source: "10.8.0.4", target: "10.20.3.0/24", account: "", description: "Port scan", output: "2 hosts, up", outcome: "Two web servers", tags: [], finding: "" }]);
  });

  it.each([
    ["2026-12-04T14:05:00Z", "2026-12-04T14:05:00Z"],
    ["2026-12-04T14:05:00.123+02:00", "2026-12-04T12:05:00Z"],
    ["2026-12-04 14:05:00 UTC", "2026-12-04T14:05:00Z"],
    ["2026-12-04 14:05", "2026-12-04T13:05:00Z"],
    ["04.12.2026 14:05", "2026-12-04T13:05:00Z"],
    ["4/12/2026, 2:05 PM", "2026-12-04T13:05:00Z"],
    ["1796393100", "2026-12-04T14:05:00Z"],
    ["1796393100000", "2026-12-04T14:05:00Z"],
  ])("reads the time %s", (start, at) => expect(read(`start;tool\n${start};nmap`).rows[0]?.startedAt).toEqual(new Date(at)));

  it("finds out from the rest of the file whether the day or the month comes first", () => {
    const at = (text: string) => read(text).rows.map((r) => r.startedAt.toISOString().slice(0, 10));
    expect(at("start,tool\n04/12/2026 10:00,a\n13/12/2026 10:00,b")).toEqual(["2026-12-04", "2026-12-13"]);
    expect(at("start,tool\n12/04/2026 10:00,a\n12/13/2026 10:00,b")).toEqual(["2026-12-04", "2026-12-13"]);
    expect(read("start,tool\n04/12/2026 10:00,a").unsure).toBe(true);
    expect(read("start,tool\n04.12.2026 10:00,a").unsure).toBe(false);
  });

  it("puts a day and a time in columns of their own together", () => {
    const f = read("Date,Time,End time,Command\n2026-12-04,14:05,14:20,whoami\n2026-12-04,15:00,,id");
    expect(f.rows.map((r) => [r.startedAt.toISOString(), r.endedAt?.toISOString() ?? null, r.command])).toEqual([["2026-12-04T13:05:00.000Z", "2026-12-04T13:20:00.000Z", "whoami"], ["2026-12-04T14:00:00.000Z", null, "id"]]);
    expect(f.columns.map((c) => c.field)).toEqual(["Start", "Start", "End", "Command"]);
  });

  it("says which rows it can't use, by their number, and why", () => {
    const f = read(["start,end,tool", ",,nmap", "soon,,nmap", "2027-01-01 10:00,,nmap", "1999-01-01 10:00,,nmap", "2026-12-04 10:00,2026-12-04 09:00,nmap", "2026-03-29 02:30,,nmap", "2026-12-04 10:00,,", "2026-12-04 10:00,,nmap"].join("\n"));
    expect(f.rows).toHaveLength(1);
    expect(f.problems).toEqual([
      { row: 2, why: "The time is missing." },
      { row: 3, why: "“soon” isn't a time." },
      { row: 4, why: "It starts in the future." },
      { row: 5, why: "It starts before the year 2000." },
      { row: 6, why: "It ends before it starts." },
      { row: 7, why: "“2026-03-29 02:30” isn't a time." },
      { row: 8, why: "It has no tool, command, target or description." },
    ]);
    expect(read("tool,command\nnmap,x").problems).toEqual([{ row: 1, why: "No column has the time. Name one of the columns Start." }]);
    expect(read("").rows).toEqual([]);
  });

  it("keeps to what an entry holds, and says so", () => {
    const f = read(`start,tool,output,tags,command\n2026-12-04 10:00,nmap,${"x".repeat(LOG_TEXT.output + 5)},"recon; web, recon",'=1+1`);
    expect(f.cut).toBe(1);
    expect(f.rows[0]!.output).toHaveLength(LOG_TEXT.output);
    expect(f.rows[0]).toMatchObject({ tags: ["recon", "web"], command: "=1+1" });
    const many = read(["start,tool", ...Array.from({ length: LOG_FILE_MAX + 3 }, () => "2026-12-04 10:00,nmap")].join("\n"));
    expect(many.more).toBe(true);
    expect(many.rows).toHaveLength(LOG_FILE_MAX);
  });

  it("counts the rows that look like they hold a password", () => {
    expect(read("start,command\n2026-12-04 10:00,curl -u a:Hunter2 x\n2026-12-04 10:00,id").secrets).toBe(1);
  });
});

it("shows what a terminal wrote as text", () => {
  expect(plainOutput("\x1b[1;32mopen\x1b[0m\r\nnext\u0000\x07\ttab \x1b]0;title\x07end")).toBe("open\nnext\ttab end");
});

describe("was this us", () => {
  const verdict = (o: Partial<Parameters<typeof answerFrom>[0]>) => answerFrom({ during: 0, matching: null, open: 0, minutes: 15, ...o }).verdict;
  it("says no more than the log knows", () => {
    expect(verdict({ during: 3, matching: 1 })).toBe("yes");
    expect(verdict({ during: 3 })).toBe("working");
    expect(verdict({ during: 3, matching: 0 })).toBe("other");
    expect(verdict({ during: 3, matching: 0, open: 1 })).toBe("maybe");
    expect(verdict({ open: 1 })).toBe("maybe");
    expect(verdict({ matching: 0 })).toBe("nothing");
    expect(answerFrom({ during: 0, matching: null, open: 0, minutes: 15 }).text).toContain("ask the team before you rule it out");
  });
});
