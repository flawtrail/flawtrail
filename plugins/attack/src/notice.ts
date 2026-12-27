import { version } from "./attack.json";

// On its own, so that a screen that only needs the version doesn't carry the whole list.

/** MITRE's terms ask for this wherever their work is shown. */
export const NOTICE = "© The MITRE Corporation. This work is reproduced and distributed with the permission of The MITRE Corporation.";
export const ABOUT = `MITRE ATT&CK for Enterprise, version ${version}. ${NOTICE}`;
