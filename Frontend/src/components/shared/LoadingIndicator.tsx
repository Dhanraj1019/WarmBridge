import { LoaderCircle } from "lucide-react";
import { cn } from "../../lib/cn";

export function LoadingIndicator({ className }: { className?: string }) {
  return (
    <LoaderCircle
      aria-hidden="true"
      className={cn(
        "size-5 shrink-0 animate-spin motion-reduce:animate-none",
        className,
      )}
    />
  );
}
