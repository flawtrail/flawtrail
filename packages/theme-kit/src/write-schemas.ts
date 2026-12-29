import { writeFileSync } from "node:fs";
import { SCHEMAS, jsonSchema } from "./schemas";

for (const name of SCHEMAS) writeFileSync(new URL(`../schemas/${name}.schema.json`, import.meta.url), `${JSON.stringify(jsonSchema(name), null, 2)}\n`);
