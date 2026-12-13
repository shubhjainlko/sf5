import { useState, type ReactNode } from "react";
import { RefreshCw, Table } from "lucide-react";

export interface ChartTableData {
  caption: string;
  headers: ReadonlyArray<string>;
  rows: ReadonlyArray<ReadonlyArray<string | number>>;
}

interface ChartFrameProps {
  title: string;
  subtitle?: string;
  legend?: ReactNode;
  headerRight?: ReactNode;
  loading?: boolean;
  error?: string | null;
  empty?: boolean;
  emptyMessage?: string;
  emptyActionLabel?: string;
  onRetry?: () => void;
  tableData?: ChartTableData | null;
  summarySentence?: ReactNode;
  heightClassName?: string;
  children: ReactNode;
}

/**
 * Shared accessible chart container providing consistent loading skeletons,
 * error retry banners, empty states, and an accessible tabular alternative.
 */
export function ChartFrame({
  title,
  subtitle,
  legend,
  headerRight,
  loading = false,
  error = null,
  empty = false,
  emptyMessage = "No chart telemetry available yet.",
  emptyActionLabel = "Load telemetry",
  onRetry,
  tableData = null,
  summarySentence,
  heightClassName = "min-h-[260px]",
  children,
}: ChartFrameProps) {
  const [showTable, setShowTable] = useState(false);

  return (
    <section
      aria-label={title}
      className="rounded-2xl border border-subtle bg-surface p-5 sm:p-6"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-ink">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-secondary">{subtitle}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {legend}
          {headerRight}
          {tableData && tableData.rows.length > 0 && !loading && !error && !empty && (
            <button
              type="button"
              onClick={() => setShowTable((prev) => !prev)}
              aria-pressed={showTable}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-subtle bg-elevated px-2.5 text-xs font-medium text-ink transition hover:border-accentCyan/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-accentCyan"
            >
              <Table className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#22D3EE]" aria-hidden="true" />
              <span>{showTable ? "Chart view" : "Data table"}</span>
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div
          role="status"
          aria-label={`Loading ${title}`}
          className={`flex flex-col justify-between rounded-xl border border-subtle bg-elevated/45 p-5 ${heightClassName}`}
        >
          <div className="h-4 w-44 animate-pulse rounded bg-subtle/70" />
          <div className="my-4 h-36 w-full animate-pulse rounded-lg bg-subtle/50" />
          <div className="flex justify-between">
            <div className="h-3 w-20 animate-pulse rounded bg-subtle/70" />
            <div className="h-3 w-20 animate-pulse rounded bg-subtle/70" />
          </div>
        </div>
      ) : error ? (
        <div
          role="alert"
          className={`flex flex-col items-center justify-center gap-3 rounded-xl border border-[#E5533D]/55 bg-[#E5533D]/10 p-6 text-center ${heightClassName}`}
        >
          <p className="max-w-md text-sm font-medium text-[#B91C1C] dark:text-[#F87171]">{error}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#E5533D]/50 bg-surface px-4 text-xs font-semibold text-ink transition hover:border-[#E5533D]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Retry evaluation</span>
            </button>
          )}
        </div>
      ) : empty ? (
        <div
          className={`flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-subtle bg-elevated/40 p-6 text-center ${heightClassName}`}
        >
          <p className="max-w-md text-sm text-secondary">{emptyMessage}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#F2A93B] px-5 py-2 text-sm font-semibold text-[#05080F] transition hover:opacity-90"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>{emptyActionLabel}</span>
            </button>
          )}
        </div>
      ) : showTable && tableData ? (
        <div className="overflow-x-auto rounded-xl border border-subtle">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">{tableData.caption}</caption>
            <thead className="bg-elevated text-xs font-semibold text-secondary">
              <tr>
                {tableData.headers.map((header) => (
                  <th key={header} className="px-3.5 py-2.5">
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle font-mono">
              {tableData.rows.map((row, rowIdx) => (
                <tr key={rowIdx} className="hover:bg-elevated/45">
                  {row.map((cell, cellIdx) => (
                    <td key={cellIdx} className="px-3.5 py-2 tabular-nums text-ink">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        children
      )}

      {summarySentence && !loading && !error && !empty && (
        <div className="mt-3 rounded-xl border border-subtle bg-elevated/55 px-4 py-2.5 text-xs text-ink">
          {summarySentence}
        </div>
      )}
    </section>
  );
}
