import { z } from "zod";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addTexts, AREAS, textsOf } from "@flawtrail/i18n";
import nb from "../../../locales/nb/errors.json";
import { standIn } from "../../../packages/db/src/dev/stand-in";

const createError = (e: object) => Object.assign(new Error(), e);
vi.stubGlobal("createError", createError);
vi.mock("@flawtrail/ui", () => ({ toast: {} }));
/** Who asks: nobody, or somebody with or without a language of their own. */
let person: { locale: string | null } | null = null;
let accept = "";
let organisation = "en";
vi.stubGlobal("resolveSessionUser", async () => person);
vi.stubGlobal("chosenLanguage", async () => person?.locale);
vi.stubGlobal("getRequestHeader", (_: unknown, name: string) => (name === "accept-language" ? accept : undefined));
vi.stubGlobal("db", standIn({ OrgSettings: () => [{ appLanguage: organisation }] }));
vi.stubGlobal("readBody", async (e: { body: unknown }) => e.body);
vi.stubGlobal("appLanguage", () => page);
vi.stubGlobal("$t", (key: never, values: never) => $t(key, values));
let page = "en";

// Two that aren't finished: one has most of Flawtrail and nothing for reports, one only the reports.
const copy = (area: "reports") => textsOf("nb", area)!;
addTexts("de", "reports", copy("reports"));
for (const area of Object.keys(AREAS)) if (area !== "reports" && area !== "signin") addTexts("sv", area, textsOf("nb", area)!);

const { appLanguages, checkAppLanguage, checkReportLanguage, languageOf, languages, reportLanguages } = await import("../server/utils/languages");
vi.stubGlobal("languageOf", languageOf);
const { saidIn, sayError } = await import("../server/utils/say");
const { readValid, said } = await import("../server/utils/validate");
const { $t, startLanguage } = await import("../app/utils/text");
const { errorMessage } = await import("../app/composables/useApi");

const event = (body?: unknown) => ({ body }) as never;
const refused = async (what: () => unknown) => {
  try {
    await what();
  } catch (e) {
    return e as { statusCode: number; statusMessage: string; data: { say?: { key: string; values?: object }; issues?: unknown[] } };
  }
  throw new Error("It wasn't refused.");
};

beforeEach(() => {
  person = null;
  accept = "";
  organisation = "en";
});

describe("the languages that can be chosen", () => {
  it("start with English and say how far each one is", () => {
    expect(languages()[0]).toMatchObject({ code: "en", app: 100, reports: 100 });
    expect(languages().find((l) => l.code === "nb")).toMatchObject({ name: "Norsk bokmål", app: 100, reports: 100 });
    expect(languages().find((l) => l.code === "de")).toMatchObject({ name: "Deutsch", app: 0, reports: 100 });
  });
  it("are those with every text for a report, and with most of them for Flawtrail", () => {
    expect(reportLanguages()).toEqual(["en", "de", "nb"]);
    expect(appLanguages()).toEqual(["en", "nb", "sv"]);
  });
  it("say why one can't be, and leave what somebody has", async () => {
    expect(await refused(() => checkReportLanguage("sv"))).toMatchObject({ statusCode: 409, data: { say: { key: "errors.language.notReady", values: { language: "Svenska", percent: 0 } } } });
    expect(await refused(() => checkAppLanguage("xx"))).toMatchObject({ statusCode: 400 });
    expect(() => checkReportLanguage("sv", "sv")).not.toThrow();
    expect(() => checkAppLanguage("nb")).not.toThrow();
  });
});

describe("the language somebody gets", () => {
  it("is what their browser asks for before they sign in, when it is there", async () => {
    accept = "de-DE, no;q=0.8, en;q=0.5";
    expect(await languageOf(event())).toBe("nb");
    accept = "fi";
    expect(await languageOf(event())).toBe("en");
    organisation = "nb";
    expect(await languageOf(event())).toBe("nb");
  });
  it("is their own, or the organisation's, once they have", async () => {
    accept = "en";
    organisation = "nb";
    person = { locale: null };
    expect(await languageOf(event())).toBe("nb");
    person = { locale: "en" };
    expect(await languageOf(event())).toBe("en");
    // One that this version hasn't got.
    person = { locale: "tlh" };
    expect(await languageOf(event())).toBe("nb");
  });
});

describe("what the server refuses with", () => {
  afterEach(() => void startLanguage("en"));

  it("is a sentence in English, and a name for the page", () => {
    expect(sayError(401, "signIn.wrong")).toMatchObject({ statusCode: 401, statusMessage: "Wrong email or password.", data: { say: { key: "errors.signIn.wrong" } } });
  });
  it("is in the language of the page, and in English where that isn't known", () => {
    const { statusMessage, data } = sayError(401, "signIn.wrong");
    const answer = { data: { statusMessage, data } };
    expect(errorMessage(answer)).toBe(statusMessage);
    startLanguage((page = "nb"));
    expect(errorMessage(answer)).toBe(nb.signIn.wrong);
    expect(errorMessage({ data: { statusMessage: "Only in English", data: { say: { key: "errors.gone" } } } })).toBe("Only in English");
    expect(errorMessage({ data: { statusMessage: "Only in English", data: { say: { key: "signin.login.title" } } } })).toBe("Only in English");
    page = "en";
  });
  it("can be written on the server too", async () => {
    person = { locale: "nb" };
    expect(await saidIn(event(), sayError(401, "signIn.wrong"))).toBe(nb.signIn.wrong);
    expect(await saidIn(event(), createError({ statusCode: 400, statusMessage: "As it was" }))).toBe("As it was");
  });
  it("says what is wrong with what was sent", async () => {
    const schema = z.object({ phone: z.string().regex(/^\d+$/, said("validation.phone")).optional(), title: z.string().min(1).max(5).optional() });
    expect((await refused(() => readValid(event({ phone: "x" }), schema))).data.say!.key).toBe("errors.validation.phone");
    expect(await refused(() => readValid(event({ title: "too long" }), schema))).toMatchObject({ statusCode: 400, data: { say: { key: "errors.validation.tooLong", values: { field: "title", count: 5 } }, issues: [expect.anything()] } });
    expect((await refused(() => readValid(event({ title: "" }), schema))).data.say!.key).toBe("errors.validation.empty");
  });
});
