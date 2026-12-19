import type { ReactNode } from "react";
export function SectionHeader({ title, description, actions }: {
  title: string; description?: string; actions?: ReactNode;
}) {
  return <header className="flex flex-wrap items-start justify-between gap-3">
    <div className="min-w-0"><h2 className="text-lg/7 font-semibold">{title}</h2>
      {description && <p className="mt-1 text-sm/6 text-muted-foreground">{description}</p>}
    </div>
    {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
  </header>;
}
