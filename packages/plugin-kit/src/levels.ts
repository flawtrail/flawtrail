// How far a tool for AI agents goes. In a file without anything else, because
// browsers read it too.
export const TOOL_LEVELS = {
  read: { label: "Read", where: "in the engagements they are on" },
  write: { label: "Write", where: "here in Flawtrail" },
  ask: { label: "Ask first", where: "because it leaves Flawtrail or can't be undone" },
} as const;
export type ToolLevel = keyof typeof TOOL_LEVELS;
export const ALL_TOOL_LEVELS = Object.keys(TOOL_LEVELS) as [ToolLevel, ...ToolLevel[]];
