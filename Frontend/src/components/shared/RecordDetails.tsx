import type { ReactNode } from "react";

export function InfoGrid({ items }: { items: { label: string; value: ReactNode }[] }) {
  return <dl className="info-grid">{items.map(({ label, value }) =>
    <div key={label}><dt>{label}</dt><dd>{value}</dd></div>,
  )}</dl>;
}

export function RecordDetails({ items, title = "Reference details" }: {
  items: { label: string; value: ReactNode }[];
  title?: string;
}) {
  return <details className="record-details">
    <summary>{title}</summary>
    <InfoGrid items={items} />
  </details>;
}
