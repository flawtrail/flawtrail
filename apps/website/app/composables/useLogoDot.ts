/** The dot in the logo: where the finding is that somebody plays with on the front page. */
export const useLogoDot = () => useState<"found" | "fixing" | "fixed">("logo-dot", () => "found");
