import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Analytics } from "./api";
import { number } from "./presentation";
import type { AnalyticsTone } from "./visuals";
export function InventoryDistribution({
  inventory,
}: {
  inventory: Analytics["inventory"];
}) {
  const rows = [
    {
      label: "Available",
      value: inventory.available,
      color: "var(--analytics-success)",
    },
    {
      label: "Reserved",
      value: inventory.reserved,
      color: "var(--analytics-amber-graphic)",
    },
    {
      label: "In transit",
      value: inventory.inTransit,
      color: "var(--analytics-blue)",
    },
    {
      label: "Delivered",
      value: inventory.delivered,
      color: "var(--analytics-delivered)",
    },
    {
      label: "Unaccounted",
      value: inventory.unaccounted,
      color: "var(--analytics-shortage)",
    },
    {
      label: "Written off",
      value: inventory.writtenOff,
      color: "var(--analytics-neutral)",
    },
  ];
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  if (!total) return <p>No inventory quantities have been recorded.</p>;
  return (
    <figure>
      <div
        role="img"
        aria-label={`Inventory disposition: ${rows.map((r) => `${r.label} ${number(r.value)}`).join(", ")} units`}
        className="analytics-inventory-stack"
      >
        {rows.map((row) => (
          <div
            key={row.label}
            data-state={row.label}
            style={{
              width: `${(row.value / total) * 100}%`,
              backgroundColor: row.color,
            }}
            title={`${row.label}: ${number(row.value)} clothing units`}
          />
        ))}
      </div>
      <figcaption>
        <ul className="analytics-inventory-legend">
          {rows.map((row) => (
            <li key={row.label}>
              <span
                aria-hidden="true"
                className="analytics-swatch"
                style={{ backgroundColor: row.color }}
              />
              {row.label}
              <strong>{number(row.value)} units</strong>
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}
export function Bars({
  rows,
  unit = "units",
  primaryLabel,
  secondaryLabel,
}: {
  rows: {
    label: string;
    value: number;
    secondary?: number;
    tone?: AnalyticsTone;
    state?: string;
  }[];
  unit?: string;
  primaryLabel?: string;
  secondaryLabel?: string;
}) {
  const max = Math.max(1, ...rows.flatMap((r) => [r.value, r.secondary ?? 0]));
  return (
    <div className="analytics-bars">
      {primaryLabel && (
        <p className="analytics-chart-legend">
          <span>
            <i
              className="analytics-legend-line"
              data-tone="amber"
              aria-hidden="true"
            />
            {primaryLabel}
          </span>
          {secondaryLabel && (
            <span>
              <i
                className="analytics-legend-line"
                data-tone="success"
                aria-hidden="true"
              />
              {secondaryLabel}
            </span>
          )}
        </p>
      )}
      {rows.length ? (
        rows.map((r, i) => (
          <div
            key={i}
            data-tone={r.tone ?? "amber"}
            data-state={r.state}
            className={
              r.state ? "analytics-state-bar" : "analytics-comparison-bar"
            }
          >
            <div className="flex flex-wrap justify-between gap-2 text-sm">
              <span className="min-w-0 break-words">{r.label}</span>
              <span>
                {number(r.value)}
                {r.secondary !== undefined
                  ? ` / ${number(r.secondary)}`
                  : ""}{" "}
                {unit}
              </span>
            </div>
            <div className="analytics-bar-track">
              <div
                className="analytics-bar-fill"
                style={{ width: `${(r.value / max) * 100}%` }}
              />
            </div>
            {r.secondary !== undefined && (
              <div className="analytics-bar-track analytics-bar-secondary">
                <div
                  className="analytics-bar-fill"
                  style={{ width: `${(r.secondary / max) * 100}%` }}
                />
              </div>
            )}
          </div>
        ))
      ) : (
        <p>No records to compare.</p>
      )}
    </div>
  );
}
export function Trend({ report }: { report: Analytics }) {
  const hasDays = report.trends.days.length > 0;
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [active, setActive] = useState<number | null>(null);
  const tooltipId = useId();
  useEffect(() => {
    if (!frame.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(240, Math.round(entry.contentRect.width)));
    });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, [hasDays]);
  const days = report.trends.days,
    max = Math.max(1, ...days.flatMap((d) => [d.received, d.delivered ?? 0]));
  const first = days[0]?.date ?? "1970-01-01",
    last = days.at(-1)?.date ?? first;
  const x = (date: string) =>
    34 +
    ((Date.parse(date) - Date.parse(first)) /
      Math.max(86400000, Date.parse(last) - Date.parse(first))) *
      (width - 58);
  const y = (v: number) => 205 - (v / max) * 175;
  const selected = active === null ? null : days[active];
  const delivered = (value: number | null) =>
    report.trends.available ? number(value) : "Unavailable";
  if (!days.length) return <p>No historical trend data for this period.</p>;
  return (
    <figure className="analytics-trend">
      <figcaption className="analytics-chart-legend">
        <span>
          <i
            className="analytics-legend-line"
            data-tone="amber"
            aria-hidden="true"
          />
          Actual received
        </span>
        <span>
          <i
            className="analytics-legend-line"
            data-tone={report.trends.available ? "success" : "muted"}
            aria-hidden="true"
          />
          Verified delivered{!report.trends.available && " · unavailable"}
        </span>
      </figcaption>
      {!report.trends.available && (
        <p role="status" className="mb-3 text-sm">
          Delivery comparison unavailable: some verification dates are missing.
          Receipt history remains available.
        </p>
      )}
      <div
        ref={frame}
        className="analytics-trend-frame"
        onMouseLeave={() => setActive(null)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setActive(null);
        }}
      >
        <svg
          viewBox={`0 0 ${width} 240`}
          role="img"
          aria-label="Daily actual received and verified delivered clothing quantities"
          className="analytics-trend-chart"
        >
          {[0, max / 2, max].map((value) => (
            <g key={value}>
              <line
                x1="34"
                x2={width - 24}
                y1={y(value)}
                y2={y(value)}
                className="analytics-grid-line"
              />
              <text
                x="27"
                y={y(value) + 4}
                textAnchor="end"
                className="analytics-axis-label"
              >
                {number(value)}
              </text>
            </g>
          ))}
          {(["received", "delivered"] as const).map((key) =>
            key === "delivered" && !report.trends.available ? null : (
              <g key={key}>
                <polyline
                  fill="none"
                  className={
                    key === "received"
                      ? "analytics-received-line"
                      : "analytics-delivered-line"
                  }
                  strokeWidth="3"
                  vectorEffect="non-scaling-stroke"
                  points={days
                    .map((d) => `${x(d.date)},${y(d[key] ?? 0)}`)
                    .join(" ")}
                />
                {days.map((d, index) => (
                  <circle
                    key={d.date}
                    cx={x(d.date)}
                    cy={y(d[key] ?? 0)}
                    r={active === index ? 6 : 4.5}
                    className={`analytics-trend-point ${key === "received" ? "analytics-received-point" : "analytics-delivered-point"}`}
                    role="button"
                    tabIndex={0}
                    aria-label={`${d.date}: actual received ${number(d.received)} clothing units; verified delivered ${delivered(d.delivered)} clothing units`}
                    aria-describedby={active === index ? tooltipId : undefined}
                    aria-expanded={active === index}
                    onMouseEnter={() => setActive(index)}
                    onFocus={() => setActive(index)}
                    onBlur={() => setActive(null)}
                    onClick={() => setActive(index)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setActive(index);
                      }
                    }}
                  >
                    <title>
                      {d.date}: actual received {number(d.received)}; verified
                      delivered {delivered(d.delivered)} clothing units
                    </title>
                  </circle>
                ))}
              </g>
            ),
          )}
          <text x="34" y="229" className="analytics-axis-label">
            {first}
          </text>
          <text
            x={width - 24}
            y="229"
            textAnchor="end"
            className="analytics-axis-label"
          >
            {last}
          </text>
        </svg>
        {selected && (
          <div role="tooltip" id={tooltipId} className="analytics-tooltip">
            <strong>
              {selected.date} <span>UTC</span>
            </strong>
            <dl>
              <div>
                <dt>Actual received</dt>
                <dd>{number(selected.received)}</dd>
              </div>
              <div>
                <dt>Verified delivered</dt>
                <dd>{delivered(selected.delivered)}</dd>
              </div>
            </dl>
            <small>clothing units · socks counted as pairs</small>
          </div>
        )}
      </div>
      <p className="analytics-chart-help">
        Dots are recorded event dates; connecting lines are visual guides, not
        additional records. Hover, tap or focus a dot for exact clothing units.
        Escape dismisses the tooltip.
      </p>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer py-2">
          View exact daily quantities
        </summary>
        <DataTable
          label="Daily activity"
          headings={["Date (UTC)", "Received", "Pledged", "Verified delivered"]}
          rows={days.map((d) => [
            d.date,
            number(d.received),
            number(d.pledged),
            number(d.delivered),
          ])}
        />
      </details>
    </figure>
  );
}
export function DataTable({
  label,
  headings,
  rows,
  columnTones,
}: {
  label: string;
  headings: string[];
  rows: ReactNode[][];
  columnTones?: (AnalyticsTone | undefined)[];
}) {
  return rows.length ? (
    <div
      className="analytics-table"
      role="region"
      aria-label={label}
      tabIndex={0}
    >
      <table role="table">
        <caption className="sr-only">{label}</caption>
        <thead>
          <tr>
            {headings.map((h) => (
              <th
                key={h}
                scope="col"
                data-numeric={h !== headings[0] && h !== "Status"}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) =>
                j === 0 ? (
                  <th key={j} scope="row">
                    {cell}
                  </th>
                ) : (
                  <td
                    key={j}
                    data-label={headings[j]}
                    data-numeric={headings[j] !== "Status"}
                    data-tone={columnTones?.[j]}
                  >
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p className="py-4 text-muted-foreground">No records for this breakdown.</p>
  );
}
