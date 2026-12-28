// What a page fetches once somebody can write on it. A file of its own, because
// asking for all of @flawtrail/editor later would tie the editor to every page that
// uses the smallest thing from it at once.
export { FlawtrailEditor, applyAiText, goToTodo, insertAiTextAfter, selectionMarkdown, surroundingText } from "@flawtrail/editor";
