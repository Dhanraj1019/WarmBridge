import type { ReactNode } from "react";

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: ReactNode;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
      {eyebrow && (
        <p className="mb-2 text-xs/4.5 font-medium text-muted-foreground">
          {eyebrow}
        </p>
      )}
      <h1 className="text-2xl/8 font-semibold break-words lg:text-[30px]/[38px]">
        {title}
      </h1>
      <p className="mt-2 max-w-prose text-base/6 text-muted-foreground lg:text-sm/5.5">
        {description}
      </p>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}
