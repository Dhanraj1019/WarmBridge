import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";
export function Select({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-12 w-full min-w-0 rounded-md border border-control-border bg-card px-3 text-base/6 text-foreground disabled:bg-disabled-bg aria-invalid:border-error lg:h-11 lg:text-sm/5",
        className,
      )}
      {...props}
    />
  );
}
