// `pnpm files:move`: moves uploads from the folder to the bucket (files/move.ts).
// Only for whoever runs the server.
import { getPrisma } from "../client";
import { checkFiles } from "../files/check";
import { AssetError } from "../files/error";
import { moveFiles } from "../files/move";
import { s3Settings } from "../files/s3";
import { CheckError } from "../health";
import { loadEnv, run } from "./cli";
import { SetupError } from "./error";

const SHOW = 50;
const files = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;
const listed = (lines: string[]) => [...lines.slice(0, SHOW), ...(lines.length > SHOW ? [`and ${lines.length - SHOW} more`] : [])].map((l) => `  ${l}`).join("\n");

loadEnv();
const prisma = getPrisma();

await run(prisma, async () => {
  if (!process.env.SECRETS_KEY) throw new SetupError("Set SECRETS_KEY in .env first: without it, no file can be read.");
  try {
    await checkFiles();
    let shown = Date.now();
    const r = await moveFiles(prisma, undefined, (done, all) => {
      if (Date.now() - shown < 5000) return;
      shown = Date.now();
      console.log(`${done} of ${files(all)}`);
    });
    if (s3Settings(process.env)) console.log(r.moved ? `${files(r.moved)} moved to the bucket.` : "Nothing was left to move.");
    else console.log("Uploads are kept in the folder, so there is nothing to move. A bucket needs the S3_ settings: docs/OPERATIONS.md, \"In an S3 bucket\".");
    if (r.missing.length) console.log(`\n${files(r.missing.length)} in the database ${r.missing.length === 1 ? "isn't" : "aren't"} in the storage. A backup may still have ${r.missing.length === 1 ? "it" : "them"}:\n${listed(r.missing)}`);
    if (r.problems.length) throw new SetupError(`${files(r.problems.length)} couldn't be moved and ${r.problems.length === 1 ? "was" : "were"} left in the folder:\n${listed(r.problems.map((p) => `${p.path}: ${p.why}`))}`);
  } catch (e) {
    throw e instanceof AssetError || e instanceof CheckError ? new SetupError(e.message) : e;
  }
});
