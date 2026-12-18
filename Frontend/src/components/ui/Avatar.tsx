import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";

export function Avatar({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-full border border-glacier bg-primary-hover text-sm/5 text-primary-foreground",
        className,
      )}
      {...props}
    />
  );
}
