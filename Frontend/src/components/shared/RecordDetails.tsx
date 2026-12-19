import type { ReactNode } from "react";

export function shortReference(value: string) {
  return value.length > 20 ? `${value.slice(0, 8)}\u2026${value.slice(-4)}` : value;
}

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
