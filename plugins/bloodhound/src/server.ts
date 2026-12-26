import { definePlugin, type ImportInput, type Flawtrail } from "@flawtrail/plugin-kit";
import { Directory } from "./directory.ts";
import { type Graph, judgeGraph, readGraph } from "./graph.ts";
import { Issues } from "./issues.ts";
import { judge } from "./judge.ts";
import { readCollection } from "./read.ts";
import { compare, oneLine, were } from "./text.ts";

// One importer for both kinds of files. People have "something from
// BloodHound" and shouldn't have to know which kind it is, and a ZIP can have
// both. Its id is also the tag that findings get.

const NOT_OURS = "Choose the ZIP or a JSON file from SharpHound, bloodhound.py or RustHound, or a graph saved with Export in BloodHound.";

export default definePlugin({
  importers: {
    async bloodhound({ files, includeInformational }, flawtrail) {
      const issues = new Issues(includeInformational);
      const dir = new Directory();
      const graphs: Graph[] = [];
      let broken = 0;
      const strange: string[] = [];
      // By name, which starts with the date: when an object is in two files, the newer one counts.
      for (const { name } of [...files].sort((a, b) => compare(base(a.name), base(b.name)) || compare(a.name, b.name))) {
        const file = oneLine(base(name), 100);
        const skipped = await read(name, file, flawtrail, dir, graphs, issues);
        if (skipped === null) strange.push(file);
        else broken += skipped;
      }
      if (!dir.types.size && !graphs.length) throw new Error(`There is no BloodHound data in this file. ${NOT_OURS}`);

      if (strange.length) issues.warn(`Left out, because it isn't from BloodHound: ${strange.join(", ")}`);
      if (broken) {
        issues.skipped += broken;
        issues.warn(`${were(broken, "object")} skipped: there is no id in it.`);
      }
      if (dir.types.size) judge(dir, issues);
      for (const g of graphs) judgeGraph(g, issues);
      return issues.result();
    },
  },
});

const base = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** Reads one file, and forgets everything about it that isn't needed. Returns how many objects were skipped, or null for a file of something else. */
async function read(name: ImportInput["fileName"], file: string, flawtrail: Flawtrail, dir: Directory, graphs: Graph[], issues: Issues): Promise<number | null> {
  const doc = parse(await flawtrail.files.text(name), file);
  const graph = readGraph(doc, file);
  if (graph) {
    graphs.push(graph);
    return 0;
  }
  return readCollection(doc, file, dir, (w) => issues.warn(w));
}

function parse(text: string, file: string): unknown {
  try {
    return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch (e) {
    // Running out of memory isn't the file's fault.
    if (!(e instanceof SyntaxError)) throw e;
    throw new Error(`${file} isn't valid JSON, so it is damaged or was cut off. Collect again or copy the file again. If it is one of several in a ZIP, you can also take it out and import the rest.`);
  }
}
