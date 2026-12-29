// Hard limits for admin-authored custom report components. Every limit is
// enforced by the interpreter itself; exceeding one renders an inline
// `[component error: …]` marker instead of hanging or crashing the render.

/** Max template source size (UTF-8 bytes). */
export const MAX_TEMPLATE_BYTES = 64 * 1024;
/** Max custom CSS size (UTF-8 bytes). */
export const MAX_CSS_BYTES = 32 * 1024;
/** Max nesting depth of a single expression's AST. */
export const MAX_EXPR_DEPTH = 100;
/** Max element nesting depth in a template. */
export const MAX_ELEMENT_DEPTH = 100;
/** Max VNodes one component render may produce. */
export const MAX_RENDERED_NODES = 20_000;
/** Max iterations of one `v-for` (also the cap for `n in N`). */
export const MAX_LOOP_ITERATIONS = 1_000;
/** Max expression-evaluation steps per component render (callbacks included). */
export const MAX_EVAL_STEPS = 1_000_000;
/** Max time one template may take to render, in milliseconds. */
export const MAX_RENDER_MS = 10_000;
/** Max time for checking all of a theme's templates, which the server does on save. */
export const MAX_CHECK_MS = 5_000;
/** Max characters of text / attribute output per component render. */
export const MAX_OUTPUT_CHARS = 2_000_000;
/** Max nesting of custom components inside custom components. */
export const MAX_COMPONENT_DEPTH = 3;
/** Max nesting of findings written out in the texts of others. */
export const MAX_FINDING_DEPTH = 3;
/** Max nesting of a theme's templates inside each other (they may recurse). */
export const MAX_PARTIAL_DEPTH = 32;
/** Max size of one theme template and of a theme's CSS (UTF-8 bytes). */
export const MAX_THEME_TEMPLATE_BYTES = 128 * 1024;
export const MAX_THEME_CSS_BYTES = 256 * 1024;

export function byteLength(s: string): number {
  return new TextEncoder().encode(s).length;
}
