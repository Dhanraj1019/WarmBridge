import type { ComponentProps } from "react";
import { cn } from "../../lib/cn";

export function FieldError({ className, ...props }: ComponentProps<"p">) {
  return (
    <p
      role="alert"
      className={cn("mt-2 text-sm/5 text-error", className)}
      {...props}
    />
  );
}

export function FormAlert({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      role="alert"
      className={cn(
        "rounded-md border border-error bg-error-bg p-3 text-sm/5 text-error",
        className,
      )}
      {...props}
    />
  );
}
