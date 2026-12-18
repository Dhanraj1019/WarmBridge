import { cn } from "../../lib/cn";

export type ButtonVariant = "primary" | "secondary" | "quiet" | "inverse";

const variants: Record<ButtonVariant, string> = {
  primary:
    "bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-active",
  secondary:
    "border-control-border bg-card text-foreground hover:bg-secondary active:bg-muted",
  quiet: "bg-transparent text-foreground hover:bg-secondary active:bg-muted",
  inverse:
    "bg-transparent text-sidebar-muted hover:bg-primary-hover hover:text-primary-foreground active:bg-primary-active focus-visible:outline-primary-foreground",
};

export function buttonStyles(
  variant: ButtonVariant = "primary",
  className?: string,
) {
  return cn(
    "inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-md border border-transparent px-4 text-sm/5 font-medium no-underline transition-colors duration-150 lg:h-10 disabled:cursor-not-allowed disabled:border-transparent disabled:bg-disabled-bg disabled:text-disabled-text [&_svg]:shrink-0",
    variants[variant],
    className,
  );
}
