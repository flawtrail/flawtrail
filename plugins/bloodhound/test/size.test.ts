import { afterAll, beforeAll, expect, it } from "vitest";
import { closeSandboxes } from "@flawtrail/plugin-kit/testing";
import { ace, collection, computer, DOMAIN, find, group, guid, known, localGroup, ref, sessions, sid, user, world } from "./build.ts";
import { byRule, path, read, start } from "./plugin.ts";

// A large domain: 20,000 users, 5,000 computers and 3,000 groups, each with
// 20 entries in its access list, some inherited and some of its own. Code gets
// 60 seconds and 768 MB for an import. The Ł makes JavaScript use two bytes
// for every character of a file, as one such name in a domain does.

const USERS = 20_000;
const COMPUTERS = 5_000;
const GROUPS = 3_000;

beforeAll(start);
afterAll(closeSandboxes);

it("reads a large domain", { timeout: 100_000 }, async () => {
  /** What every object has, and what differs from one to the next. */
  const aces = (i: number) => [
    ...[512, 519, 518, 526, 527].map((rid) => ace(sid(rid), "GenericAll", "Group", true)),
    ...["GenericWrite", "WriteDacl", "WriteOwner", "AllExtendedRights"].map((r) => ace(known("S-1-5-32-544"), r, "Group", true)),
    ace(known("S-1-5-32-548"), "GenericAll"),
    ...Array.from({ length: 10 }, (_, k) => ace(sid(100_000 + ((i * 7 + k * 131) % GROUPS)), ["GenericAll", "ForceChangePassword", "WriteSPN", "AddMember", "GenericWrite"][k % 5]!, "Group", k > 4)),
  ];
  const files = collection(
    world((w) => {
      for (let i = 0; i < USERS; i++) w.users.push(user(200_000 + i, `USER${i}`, { description: "Avdeling for økonomi, Tromsø", hasspn: i % 100 === 0, dontreqpreauth: i % 1000 === 0, displayname: `Bruker nummer ${i} Łuk`, email: `user${i}@nordlys.example`, distinguishedname: `CN=USER${i},OU=PEOPLE,DC=NORDLYS,DC=EXAMPLE` }, { Aces: aces(i) }));
      for (let i = 0; i < COMPUTERS; i++)
        w.computers.push(
          computer(300_000 + i, `PC${i}`, { operatingsystem: i % 10 ? "Windows 11 Enterprise" : "Windows 10 Enterprise", haslaps: i % 3 > 0 }, {
            Aces: aces(i), ContainedBy: ref(guid(2), "OU"), Sessions: sessions(sid(200_000 + (i % USERS)), sid(200_000 + ((i * 3) % USERS))),
            LocalGroups: [localGroup(sid(300_000 + i), 544, [sid(512), sid(100_000 + (i % GROUPS))])],
          }),
        );
      // Groups in groups, thirty deep, with 20 people in each.
      for (let i = 0; i < GROUPS; i++) w.groups.push(group(sid(100_000 + i), `GROUP${i}`, [...Array.from({ length: 20 }, (_, k) => ref(sid(200_000 + ((i * 20 + k) % USERS)))), ...(i % 30 ? [ref(sid(100_000 + i - 1), "Group")] : [])], { Aces: aces(i) }));
      // A way that is there: everyone → GROUP5 → ADM-KARI, who is an administrator.
      find(w.groups, "GROUP5").Aces.push(ace(sid(513), "AddMember"));
      find(w.users, "ADM-KARI").Aces.push(ace(sid(100_005), "ForceChangePassword"));
    }),
  );
  const size = Object.values(files).reduce((n, f) => n + Buffer.byteLength(f), 0);
  const largest = Math.max(...Object.values(files).map((f) => Buffer.byteLength(f)));
  const from = performance.now();
  const r = await read(files);
  const seconds = (performance.now() - from) / 1000;
  console.info(`${(size / 1e6).toFixed(0)} MB, the largest file ${(largest / 1e6).toFixed(0)} MB, in ${seconds.toFixed(1)} s: ${r.issues.length} findings`);
  // It takes 10 to 18 seconds. A busy machine can take twice as long.
  expect(seconds).toBeLessThan(45);

  expect(byRule(r, "kerberoastable").affected).toHaveLength(USERS / 100);
  expect(byRule(r, "asrep-roastable").affected).toHaveLength(USERS / 1000);
  expect(byRule(r, "unsupported-windows").affected).toHaveLength(COMPUTERS / 10);
  expect(byRule(r, "laps-missing").evidence[0]!.text).toMatch(/… \d+ more were left out\.$/);
  expect(byRule(r, "rights-everybody").affected).toEqual([`DOMAIN USERS@${DOMAIN} → GROUP5@${DOMAIN}`]);
  expect(path(r).steps.map((s) => s.title)).toEqual(["DOMAIN USERS can add members to GROUP5", "GROUP5 can reset the password of ADM-KARI", "ADM-KARI is a member of TIER0-PEOPLE", "TIER0-PEOPLE is a member of DOMAIN ADMINS"]);
});
