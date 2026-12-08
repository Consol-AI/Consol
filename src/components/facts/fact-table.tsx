"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import {
  displayLabel,
  formatTableCell,
  isNumericValueType,
  type FactTable,
  type FactTableCell,
} from "@/lib/facts/value-types";
import { cn } from "@/lib/utils";

type Sort = { key: string; dir: "asc" | "desc" } | null;

function compare(a: FactTableCell | undefined, b: FactTableCell | undefined): number {
  // Missing cells always sort last.
  const aMissing = a === null || a === undefined;
  const bMissing = b === null || b === undefined;
  if (aMissing || bMissing) return aMissing === bMissing ? 0 : aMissing ? 1 : -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b));
}

function LabelCell({ value }: { value: FactTableCell | undefined }) {
  if (value === null || value === undefined) return <>—</>;
  const text = String(value);
  const isUrl = /^https?:\/\//i.test(text);
  const shown = displayLabel(text);
  return isUrl ? (
    <a
      href={text}
      target="_blank"
      rel="noreferrer noopener"
      title={text}
      className="block truncate text-[var(--console-accent)] hover:underline"
    >
      {shown}
    </a>
  ) : (
    <span title={text} className="block truncate">
      {shown}
    </span>
  );
}

/**
 * A typed table fact: headers, per-column formatting, numeric columns
 * right-aligned and sortable.
 */
export function FactTableView({
  table,
  sortable = true,
}: {
  table: FactTable;
  sortable?: boolean;
}) {
  const [sort, setSort] = useState<Sort>(null);
  const rows = useMemo(() => {
    if (!sort) return table.rows;
    const sorted = [...table.rows].sort((a, b) => compare(a[sort.key], b[sort.key]));
    return sort.dir === "desc" ? sorted.reverse() : sorted;
  }, [table.rows, sort]);

  if (table.rows.length === 0) {
    return <p className="text-[13px] text-[var(--console-muted)]">None in period.</p>;
  }

  const [label, ...rest] = table.columns;
  return (
    <div className="overflow-x-auto">
      <table className="w-full table-fixed border-collapse text-[12px]">
        <colgroup>
          <col className="w-[42%] sm:w-[48%]" />
          {rest.map((c) => (
            <col key={c.key} />
          ))}
        </colgroup>
        <thead>
          <tr className="border-b border-[var(--console-line)] text-[11px] uppercase tracking-[0.04em] text-[var(--console-faint)]">
            {table.columns.map((column) => {
              const numeric = isNumericValueType(column.type);
              const active = sort?.key === column.key;
              return (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : undefined}
                  className={cn("px-2 py-1.5 font-medium", numeric ? "text-right" : "text-left")}
                >
                  {sortable && numeric ? (
                    <button
                      type="button"
                      onClick={() =>
                        setSort(
                          active && sort!.dir === "desc"
                            ? { key: column.key, dir: "asc" }
                            : active
                              ? null
                              : { key: column.key, dir: "desc" },
                        )
                      }
                      className="inline-flex items-center gap-0.5 uppercase hover:text-[var(--console-ink)]"
                    >
                      {column.label}
                      {active ? (
                        sort!.dir === "desc" ? (
                          <ArrowDown className="size-3" />
                        ) : (
                          <ArrowUp className="size-3" />
                        )
                      ) : null}
                    </button>
                  ) : (
                    column.label
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--console-line)]">
          {rows.map((row, index) => (
            <tr key={index} className="text-[var(--console-ink)]">
              <td className="px-2 py-1.5">
                <LabelCell value={row[label!.key]} />
              </td>
              {rest.map((column) => (
                <td
                  key={column.key}
                  className={cn(
                    "px-2 py-1.5 tabular-nums",
                    isNumericValueType(column.type) ? "text-right" : "text-left",
                  )}
                >
                  {formatTableCell(column.type, row[column.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {table.complete === false ? (
        <p className="mt-2 text-[11px] text-[var(--console-faint)]">
          Provider returned partial data: more rows may exist beyond these.
        </p>
      ) : null}
    </div>
  );
}
