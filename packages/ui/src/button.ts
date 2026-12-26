import type { ButtonSize, ButtonVariant } from "./types";

const SIZE: Record<ButtonSize, string> = { xs: "h-6 px-2 gap-1 text-xs", sm: "h-8 px-3 gap-1.5 text-sm", md: "h-9 px-3.5 gap-2 text-sm" };
const SQUARE: Record<ButtonSize, string> = { xs: "size-6", sm: "size-7", md: "size-8" };
const VARIANT: Record<ButtonVariant, string> = {
  primary: "bg-primary text-primary-ink hover:bg-primary-hover shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_2px_4px_rgb(55_30_140/0.14)]",
  accent: "bg-accent text-accent-ink hover:bg-accent-hover",
  secondary: "bg-panel text-ink border border-line hover:border-line-strong hover:bg-hover",
  subtle: "bg-hover text-ink hover:bg-active",
  ghost: "text-ink-2 hover:bg-hover hover:text-ink",
  danger: "bg-danger text-white hover:brightness-110 dark:text-[#0e1316]",
};

/** What a button looks like. For Button itself, and for pages that need a link like one without the icons that Button brings. */
export const buttonClass = ({ variant = "secondary", size = "sm", square = false }: { variant?: ButtonVariant; size?: ButtonSize; square?: boolean } = {}) =>
  [
    "inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-md font-medium select-none",
    "transition-[background-color,border-color,color,box-shadow,opacity,scale] duration-150 active:scale-[0.98]",
    "disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
    "data-[pressed]:bg-active data-[pressed]:text-ink",
    (square ? SQUARE : SIZE)[size],
    VARIANT[variant],
  ].join(" ");
