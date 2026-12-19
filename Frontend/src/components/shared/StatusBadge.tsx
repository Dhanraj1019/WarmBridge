import type { ReactNode } from "react";
export function StatusBadge({ children, tone = "neutral" }: {
  children: ReactNode;
  tone?: "neutral" | "info" | "success" | "warning" | "error";
}) {
  const colors = {
    neutral: "bg-neutral-bg text-neutral", info: "bg-info-bg text-info",
    success: "bg-success-bg text-success", warning: "bg-warning-bg text-warning",
    error: "bg-error-bg text-error",
  };
  return <span className={`inline-flex max-w-full items-center rounded-md px-2.5 py-1 text-sm/5 font-medium ${colors[tone]}`}>{children}</span>;
}
