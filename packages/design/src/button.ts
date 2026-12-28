export type ButtonVariant = "primary" | "secondary" | "ghost" | "subtle" | "danger" | "accent";
export type ButtonSize = "xs" | "sm" | "md";

/** The classes of a button, or of a link that looks like one. What they do is in styles/parts.css. */
export const buttonClass = ({ variant = "secondary", size = "sm", square = false }: { variant?: ButtonVariant; size?: ButtonSize; square?: boolean } = {}): string =>
  ["sk-button", variant !== "secondary" && `sk-button-${variant}`, size !== "sm" && `sk-button-${size}`, square && "sk-button-square"].filter(Boolean).join(" ");
