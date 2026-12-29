import { inject, provide, type InjectionKey, type Ref } from "vue";
import type { ComponentDef, RenderContext } from "@flawtrail/renderer";
import type { DocNode, SpellingIssue } from "@flawtrail/core";

export interface UploadedImage {
  assetId: string;
  src: string;
  width?: number | null;
  height?: number | null;
}

export interface SnippetItem {
  id: string;
  name: string;
  description: string;
  content: DocNode;
}

/**
 * What the editor needs from the host application. Provided once above the
 * editor; node views read it with useEditorEnv().
 */
export interface EditorEnv {
  /** Every component the document may use (built-ins and custom). */
  components: Ref<ComponentDef[]>;
  /** What the theme of the document is called. The menus list the components it brings along under it. */
  themeName?: Ref<string>;
  /** The render context used for live component previews (theme, fields, language). */
  renderCtx: Ref<RenderContext>;
  snippets?: Ref<SnippetItem[]>;
  /** Null when the person thought better of it before anything was uploaded. */
  upload?: (file: File) => Promise<UploadedImage | null>;
  assetUrl: (assetId: string) => string;
  /** Asked to start a comment on the current selection; returns the new thread id. */
  comment?: (quote: string) => Promise<string | null>;
  /** Opens the AI assistant on the current selection. */
  ai?: () => void;
  /** Whether AI is available for this document. */
  aiEnabled?: Ref<boolean>;
  /** Which words in the text say that something is still to be written. */
  todoWords?: Ref<string[]>;
  /** Spelling and grammar checks. Without it the browser's own spell checker is used. */
  spelling?: SpellingEnv;
}

export interface SpellingEnv {
  /** Languages `check` accepts. Text in any other keeps the browser's spell checker. */
  languages: Ref<string[]>;
  /** The person's own switch. */
  on: Ref<boolean>;
  /** Finds the mistakes in a text; rejects when the checker can't be reached. */
  check: (text: string, language: string, signal: AbortSignal) => Promise<SpellingIssue[]>;
  /** What the person chose to ignore, as keys from ignoreKey(). */
  ignored: Ref<ReadonlySet<string>>;
  ignore: (key: string) => void;
}

export const EDITOR_ENV: InjectionKey<EditorEnv> = Symbol("flawtrail-editor-env");

export function provideEditorEnv(env: EditorEnv): void {
  provide(EDITOR_ENV, env);
}

export function useEditorEnv(): EditorEnv {
  const env = inject(EDITOR_ENV, null);
  if (!env) throw new Error("Flawtrail editor: provideEditorEnv() was not called above the editor.");
  return env;
}
