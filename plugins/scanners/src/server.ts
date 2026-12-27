import { definePlugin } from "@flawtrail/plugin-kit";
import { acunetix } from "./acunetix.ts";
import { calls, csv } from "./formats/server.ts";
import { invicti } from "./invicti.ts";
import { nexpose } from "./nexpose.ts";
import { nikto } from "./nikto.ts";
import { nmap } from "./nmap.ts";
import { openvas } from "./openvas.ts";
import { pingcastle } from "./pingcastle.ts";
import { prowler } from "./prowler.ts";
import { qualys } from "./qualys.ts";
import { scoutsuite } from "./scoutsuite.ts";
import { testssl } from "./testssl.ts";

// Each is in plugin.json too, with the files it takes and how to recognise them.
export default definePlugin({ importers: { nmap, testssl, openvas, qualys, nexpose, acunetix, invicti, nikto, prowler, scoutsuite, pingcastle, csv }, calls });
