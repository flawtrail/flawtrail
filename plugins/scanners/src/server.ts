import { definePlugin } from "@flawtrail/plugin-kit";
import { nmap } from "./nmap.ts";
import { openvas } from "./openvas.ts";
import { testssl } from "./testssl.ts";

export default definePlugin({ importers: { nmap, testssl, openvas } });
