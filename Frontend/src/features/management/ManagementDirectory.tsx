import type { ReactNode } from "react";

export function ManagementDirectory({
  columns,
  rows,
}: {
  columns: string[];
  rows: { id: string; cells: ReactNode[] }[];
}) {
  return (
    <table
      role="table"
      className="block w-full text-left text-sm md:table md:table-fixed"
    >
      <thead
        role="rowgroup"
        className="sr-only md:not-sr-only md:table-header-group"
      >
        <tr role="row" className="border-b border-border">
          {columns.map((column) => (
            <th
              role="columnheader"
              key={column}
              scope="col"
              className="bg-muted/40 px-4 py-3 font-medium"
            >
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup" className="grid gap-4 md:table-row-group">
        {rows.map((row) => (
          <tr
            role="row"
            key={row.id}
            className="grid min-w-0 gap-3 rounded-lg border border-border bg-card p-4 md:table-row md:border-x-0 md:p-0"
          >
            {row.cells.map((cell, index) => (
              <td
                role="cell"
                key={columns[index]}
                className="block min-w-0 break-words md:table-cell md:px-4 md:py-4 md:align-top"
              >
                <span
                  aria-hidden="true"
                  className="mb-1 block text-xs font-medium text-muted-foreground md:hidden"
                >
                  {columns[index]}
                </span>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
