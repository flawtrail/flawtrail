import "@flawtrail/renderer/fonts";
import "./base.css";
import { addTexts } from "@flawtrail/i18n";
import { PrintView } from "@flawtrail/renderer";
import { createApp } from "vue";
import type { Inspector } from "../src/finding";
import { getReport } from "./api";
import { inspectorFor } from "./inspect";

// The print view of a report, as in the app (apps/web/app/pages/print/[id].vue). `render`
// and `check` open it in Chrome with ?job=, and wait for window.__FLAWTRAIL_READY.

const query = new URLSearchParams(location.search);
const job = query.get("job") ?? "";
getReport(query)
  .then(({ report, texts }) => {
    if (texts) addTexts(report.meta.language, "reports", texts);
    document.documentElement.lang = report.meta.language;
    document.title = report.meta.title || "Report";
    (window as { __FLAWTRAIL_INSPECTOR?: Inspector }).__FLAWTRAIL_INSPECTOR = inspectorFor(report.tokens.numbering.countCover);
    createApp(PrintView, { report, trace: query.has("trace"), address: (id: string) => `/api/assets/${encodeURIComponent(id)}?job=${encodeURIComponent(job)}` }).mount("#app");
  })
  .catch((e: unknown) => ((window as { __FLAWTRAIL_ERROR?: string }).__FLAWTRAIL_ERROR = String((e as Error)?.message ?? e)));
