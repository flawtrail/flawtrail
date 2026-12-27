import { loadTexts } from "@flawtrail/i18n/files";
import { sayError } from "../server/utils/say";

// As in the running app: the texts are there, and the server has its way to refuse.
loadTexts();
Object.assign(globalThis, { sayError });
