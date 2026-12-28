import { db } from "@flawtrail/db";
import { $t } from "@flawtrail/i18n/say";
import { loadTexts } from "@flawtrail/i18n/files";
import { sayError } from "../server/utils/say";

// As in the running app: the texts are there, in English, and the server has its way to refuse and its database.
loadTexts();
Object.assign(globalThis, { $t, sayError, db });
