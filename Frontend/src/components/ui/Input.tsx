import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return (
    <input
      className={cn(
        "h-12 w-full min-w-0 rounded-md border border-control-border bg-card px-3 text-base/6 text-foreground transition-colors duration-150 placeholder:text-muted-foreground hover:enabled:border-foreground disabled:cursor-not-allowed disabled:bg-disabled-bg disabled:text-disabled-text aria-invalid:border-error lg:h-11 lg:text-sm/5",
        className,
      )}
      {...props}
    />
  );
}
