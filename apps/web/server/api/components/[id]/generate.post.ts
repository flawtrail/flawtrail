import { BUILTIN_COMPONENT_NAMES, customComponentInputSchema } from "@flawtrail/core";
import { designRequestSchema, streamDesign } from "../../../utils/ai/designer";
import { generateComponent } from "../../../utils/ai/component-code";

const body = customComponentInputSchema.pick({ label: true, description: true, inline: true, args: true, template: true, css: true }).extend(designRequestSchema.shape);

// Propose a component from a description, starting from what the designer has
// open (saved or not). Nothing is stored.
export default defineEventHandler(async (event) => {
  const user = await requirePermission(event, "components.manage");
  const id = param(event);
  const { request, attachments, label, ...current } = await readValid(event, body);
  const all = await prisma.componentDefinition.findMany({ select: { id: true, name: true } });
  if (!all.some((c) => c.id === id)) notFound("That component");
  return streamDesign(event, user, { entityType: "component", entityId: id }, attachments, (ask, onStatus) =>
    generateComponent({ ask, onStatus, request, attachments, label, current, componentNames: [...BUILTIN_COMPONENT_NAMES, ...all.filter((c) => c.id !== id).map((c) => c.name)] }),
  );
});
