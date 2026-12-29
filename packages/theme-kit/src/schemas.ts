import { componentArgSchema, themeBuiltinGroupSchema, themeOwnFieldSchema, themeOwnGroupSchema, themeTokenFieldSchema, themeTokensSchema } from "@flawtrail/core";
import { themeJsonSchema } from "@flawtrail/plugin-kit/theme-files";
import { z } from "zod";
import { reportFileSchema } from "./report-file";

// JSON schemas of the files people write, for editors that check and complete them while
// somebody types. Made from what reads the files, so that both say the same; the files in
// schemas/ are written by write-schemas.ts, and a test holds them to this.

export const SCHEMAS = ["theme", "settings", "component", "report"] as const;
export type SchemaName = (typeof SCHEMAS)[number];

/** Where an editor finds one, wherever the theme is. */
export const schemaAddress = (name: SchemaName): string => `https://raw.githubusercontent.com/flawtrail/flawtrail/main/packages/theme-kit/schemas/${name}.schema.json`;

type Json = Record<string, unknown> & { properties?: Record<string, Json>; required?: string[] };
const of = (schema: z.ZodType): Json => {
  const { $schema: _, ...json } = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Json;
  return json;
};
/** An editor's own line. The kit takes it, and it isn't part of the theme. */
const EDITOR = { type: "string", description: "Which schema an editor checks this file with" };

function theme(): Json {
  const file = of(themeJsonSchema);
  const { schemaVersion: _, code: __, ...values } = of(themeTokensSchema).properties!;
  return { ...file, properties: { $schema: EDITOR, ...file.properties, values: { type: "object", description: "Colours, fonts, sizes and choices. What isn't here is as Flawtrail has it", properties: values, additionalProperties: false } } };
}
function settings(): Json {
  const group = of(themeOwnGroupSchema);
  const fields = { type: "array", maxItems: 80, items: { anyOf: [of(themeTokenFieldSchema), of(themeOwnFieldSchema)] } };
  return { type: "object", properties: { $schema: EDITOR, groups: { type: "array", maxItems: 40, items: { anyOf: [of(themeBuiltinGroupSchema), { ...group, properties: { ...group.properties, fields } }] } } }, additionalProperties: false };
}
const component = (): Json => ({
  type: "object",
  description: "What one of the theme's own components is called and can be set to. A built-in one that the theme draws its own way has no such file",
  properties: {
    $schema: EDITOR,
    label: { type: "string", minLength: 1, maxLength: 80 },
    description: { type: "string", maxLength: 400 },
    icon: { type: "string", maxLength: 40 },
    inline: { type: "boolean", description: "It stands in a line of text" },
    properties: { type: "array", maxItems: 40, description: "What a report can set", items: of(componentArgSchema) },
  },
  additionalProperties: false,
});

const MADE: Record<SchemaName, { title: string; schema: () => Json }> = {
  theme: { title: "theme.json of a Flawtrail report theme", schema: theme },
  settings: { title: "settings.json of a Flawtrail report theme", schema: settings },
  component: { title: "components/NAME.json of a Flawtrail report theme", schema: component },
  report: { title: "A made-up report to look at a Flawtrail report theme with", schema: () => of(reportFileSchema) },
};

export function jsonSchema(name: SchemaName): object {
  const { title, schema } = MADE[name];
  return { $schema: "https://json-schema.org/draft/2020-12/schema", $id: schemaAddress(name), title, ...schema() };
}
