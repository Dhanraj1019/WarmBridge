import type { ReactNode } from "react";
import { Card } from "../ui/Card";

export function StatePanel({
  title,
  icon,
  pending,
  children,
}: {
  title: string;
  icon: ReactNode;
  pending?: boolean;
  children: ReactNode;
}) {
  return (
    <Card className="w-full max-w-lg text-center" aria-busy={pending}>
      <div className="mb-4 flex justify-center text-glacier">{icon}</div>
      <h1 className="mb-3 text-2xl/8 font-semibold lg:text-[30px]/[38px]">
        {title}
      </h1>
      {children}
    </Card>
  );
}
