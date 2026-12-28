import { describe, expect, it } from "vitest";
import { compare } from "../src/words.ts";
import { set, TESTER } from "./company.ts";

describe("saved replies", () => {
  it("are the same for everybody who may reply, and the same name replaces one", async () => {
    const { p, page, fetch, be, accept } = await set({ findings: [{ id: "f1", canEdit: true }] });
    const astrid = await page.reporter();
    await astrid.report();
    await fetch();
    const box = astrid.box;
    await expect(p.call("saveReply", { box, name: " ", text: "Hi" })).rejects.toThrow("Give it a name");
    await expect(p.call("saveReply", { box, name: "Thanks", text: " " })).rejects.toThrow("Write the text first");
    await p.call("saveReply", { box, name: "Thanks", text: "Thank you." });
    await p.call("saveReply", { box, name: "Known already", text: "We know." });
    expect(await p.call("saveReply", { box, name: "thanks", text: "Thank you!" })).toMatchObject([{ name: "Known already" }, { name: "thanks", text: "Thank you!" }]);

    be(TESTER);
    await expect(p.call("saveReply", { box, name: "Mine", text: "Hi" })).rejects.toThrow("you can't open it");
    accept("report-1", "f1");
    const [first] = (await p.call("savedReplies", { box })) as { id: string }[];
    expect(await p.call("dropReply", { box, id: first!.id })).toMatchObject([{ name: "thanks" }]);
    expect(await p.call("dropReply", { box, id: "saved:../x" })).toHaveLength(1);
  });
});

describe("two severities next to each other", () => {
  it("says in words where they differ, and nothing about two versions", () => {
    const rows = compare("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N", "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N")!;
    expect(rows).toHaveLength(8);
    expect(rows.filter((r) => r.theirs !== r.ours)).toEqual([{ name: "Privileges required", theirs: "None", ours: "Low" }, { name: "Integrity", theirs: "High", ours: "None" }]);
    expect(compare("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:N", "CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:N/VA:N/SC:N/SI:N/SA:N")).toBeNull();
  });
});
