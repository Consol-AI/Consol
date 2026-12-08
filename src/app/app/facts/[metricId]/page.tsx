import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { CopyButton } from "@/components/facts/copy-button";
import { FactEditor } from "@/components/facts/fact-editor";
import { FactTableView } from "@/components/facts/fact-table";
import {
  HydrateFactButton,
  SyncConnectorButton,
} from "@/components/facts/hydrate-button";
import { Sparkline } from "@/components/facts/sparkline";
import { requirePageViewer } from "@/lib/auth";
import { getConnector } from "@/lib/connectors/registry";
import { getMetric, listMetricRuns, metricValueLabel } from "@/lib/facts";
import { formatPeriod, formatTimestamp } from "@/lib/facts/display";
import type { SemanticMetric, SemanticMetricRun } from "@/lib/facts/types";
import {
  formatFactDisplay,
  isFactTable,
  isNumericValueType,
  jsonSummary,
  legacyTableSegments,
  rawNumber,
  showsRawValue,
  valueTypeHint,
  valueTypeLabel,
} from "@/lib/facts/value-types";
import { assertOrgAccess, ensureWorkspace } from "@/lib/factory";
import { formatRelativeTime } from "@/lib/issues/stage-meta";
import { cn } from "@/lib/utils";

const HISTORY_ROWS = 10;

const SOURCE_LABELS: Record<SemanticMetric["sourceKind"], string> = {
  manual: "Manual",
  static: "Static value",
  http: "HTTP JSON",
  connector: "Connector",
};

function When({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} title={formatTimestamp(iso)}>
      {formatRelativeTime(iso)}
    </time>
  );
}

export default async function FactDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ metricId: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const viewer = await requirePageViewer();
  const org = await ensureWorkspace(viewer);
  if (!(await assertOrgAccess(org.id, viewer.sub))) return null;

  const { metricId } = await params;
  const metric = await getMetric(org.id, metricId);
  if (!metric) notFound();
  // All stored runs (≤ 50) feed the trend; the list shows the latest few.
  const runs = await listMetricRuns(metric.id, 50);
  const query = await searchParams;
  const connectorName =
    metric.sourceKind === "connector"
      ? (metric.connectorKey ? getConnector(metric.connectorKey)?.name : null) ??
        metric.provenance.source ??
        metric.connectorKey ??
        "Connector"
      : null;

  return (
    <div className="mx-auto w-full max-w-[880px] space-y-5 px-5 py-6 md:px-8 md:py-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            href="/app/facts"
            className="inline-flex items-center gap-1.5 text-[12px] text-[var(--console-faint)] transition hover:text-[var(--console-accent)]"
          >
            <ArrowLeft className="size-3" />
            Facts
          </Link>
          <h1 className="mt-2 text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
            {metric.name}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-[var(--console-muted)]">
            <span className="font-mono">{metric.key}</span>
            <span className="rounded-full bg-[var(--console-panel)] px-2 py-px text-[11px] font-medium text-[var(--console-ink)] ring-1 ring-[var(--console-line)]">
              {valueTypeLabel(metric.valueType)}
            </span>
            {!metric.enabled ? (
              <span className="text-[11px] text-[var(--console-faint)]">disabled</span>
            ) : null}
            {metric.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-full bg-[var(--console-panel)] px-2 py-px text-[11px] text-[var(--console-muted)]"
              >
                {tag}
              </span>
            ))}
          </div>
          {query.saved ? (
            <p className="mt-2 text-[12px] text-[var(--console-muted)]">Saved.</p>
          ) : null}
        </div>
        {metric.sourceKind === "connector" ? (
          metric.connectorKey ? (
            <SyncConnectorButton connectorKey={metric.connectorKey} />
          ) : null
        ) : metric.sourceKind !== "manual" || metric.value != null ? (
          <HydrateFactButton metricId={metric.id} />
        ) : null}
      </div>

      <section className="rounded-xl bg-[var(--console-surface)] px-4 py-3 shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]">
        <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
          Current value
        </p>
        <div className="mt-1">
          <CurrentValue metric={metric} />
        </div>
        <dl className="mt-3 grid gap-x-4 gap-y-1 text-[12px] sm:grid-cols-[auto_1fr]">
          <dt className="text-[var(--console-faint)]">Source</dt>
          <dd className="text-[var(--console-muted)]">
            {metric.sourceKind === "connector" && metric.connectorKey ? (
              <Link href={`/app/connectors/${metric.connectorKey}`} className="text-[var(--console-accent)] hover:underline">
                {connectorName}
              </Link>
            ) : (
              (connectorName ?? SOURCE_LABELS[metric.sourceKind])
            )}
            {metric.provenance.url ? ` · ${metric.provenance.url}` : ""}
          </dd>
          {metric.periodStart && metric.periodEnd ? (
            <>
              <dt className="text-[var(--console-faint)]">Period</dt>
              <dd className="text-[var(--console-muted)]">
                {formatPeriod(metric.periodStart, metric.periodEnd)}
              </dd>
            </>
          ) : null}
          <dt className="text-[var(--console-faint)]">As of</dt>
          <dd className="text-[var(--console-muted)]">
            {metric.asOf ? (
              <>
                <When iso={metric.asOf} /> · {formatTimestamp(metric.asOf)}
              </>
            ) : (
              "No value yet — save a value or refresh the source."
            )}
          </dd>
          {metric.hydratedAt && metric.hydratedAt !== metric.asOf ? (
            <>
              <dt className="text-[var(--console-faint)]">Last refresh</dt>
              <dd className="text-[var(--console-muted)]">
                <When iso={metric.hydratedAt} />
              </dd>
            </>
          ) : null}
          {metric.nextRunAt ? (
            <>
              <dt className="text-[var(--console-faint)]">Next run</dt>
              <dd className="text-[var(--console-muted)]">{formatTimestamp(metric.nextRunAt)}</dd>
            </>
          ) : null}
          {metric.description ? (
            <>
              <dt className="text-[var(--console-faint)]">Meaning</dt>
              <dd className="text-[var(--console-muted)]">{metric.description}</dd>
            </>
          ) : null}
        </dl>
        {metric.lastError ? (
          <p className="mt-2 rounded-md bg-red-50 px-2 py-1.5 text-[12px] text-red-700">
            Last refresh failed: {metric.lastError}
            {metric.value != null ? " The value above is the last good one." : ""}
          </p>
        ) : null}
      </section>

      {metric.sourceKind === "connector" ? (
        <p className="text-[12px] text-[var(--console-muted)]">
          {valueTypeLabel(metric.valueType)} synced by{" "}
          {metric.connectorKey ? (
            <Link
              href={`/app/connectors/${metric.connectorKey}`}
              className="text-[var(--console-accent)] hover:underline"
            >
              {connectorName}
            </Link>
          ) : (
            "its connector"
          )}
          {" "}— read-only here. Sync now queues a sync of the whole connector.
        </p>
      ) : (
        <FactEditor metric={metric} />
      )}

      <History metric={metric} runs={runs} />
    </div>
  );
}

function CurrentValue({ metric }: { metric: SemanticMetric }) {
  const value = metric.value;
  if (value === null || value === undefined) {
    return (
      <p className={cn("text-[15px]", metric.lastError ? "text-red-600" : "text-[var(--console-faint)]")}>
        {metricValueLabel(metric)}
      </p>
    );
  }

  if (metric.valueType === "table") {
    if (isFactTable(value)) return <FactTableView table={value} />;
    // Breakdown written before tables existed: show its segments.
    const segments = typeof value === "string" ? legacyTableSegments(value) : [];
    return (
      <div className="space-y-2">
        <ol className="list-decimal space-y-1 pl-5 text-[12px] text-[var(--console-ink)]">
          {segments.map((segment, i) => (
            <li key={i} className="break-words">
              {segment}
            </li>
          ))}
        </ol>
        <p className="text-[12px] text-[var(--console-muted)]">
          Stored before facts had types.{" "}
          {metric.sourceKind === "connector"
            ? "Sync to see the full table (Sync now, above)."
            : "Save it as JSON in the table shape to see a table."}
        </p>
      </div>
    );
  }

  if (metric.valueType === "json") {
    let pretty = "";
    try {
      pretty = JSON.stringify(value, null, 2);
    } catch {
      pretty = String(value);
    }
    return (
      <details open className="group">
        <summary className="cursor-pointer text-[13px] font-medium text-[var(--console-ink)]">
          {jsonSummary(value)}
        </summary>
        <pre className="mt-2 max-h-[420px] overflow-auto rounded-md bg-[var(--console-panel)] p-3 font-mono text-[12px] text-[var(--console-ink)]">
          {pretty}
        </pre>
      </details>
    );
  }

  if ((metric.valueType === "identifier" || metric.valueType === "text") && typeof value === "string") {
    return (
      <div className="flex items-start gap-2">
        <p
          className={cn(
            "min-w-0 flex-1 whitespace-pre-wrap break-words text-[15px] text-[var(--console-ink)]",
            metric.valueType === "identifier" && "font-mono",
          )}
        >
          {value}
        </p>
        <CopyButton text={value} label="Copy value" />
      </div>
    );
  }

  const hint = valueTypeHint(metric.valueType, metric.valueOptions);
  return (
    <div>
      <p className="text-[28px] font-semibold tabular-nums tracking-tight text-[var(--console-ink)]">
        {metricValueLabel(metric)}
      </p>
      {showsRawValue(metric.valueType) && typeof value === "number" ? (
        <p className="font-mono text-[12px] text-[var(--console-muted)]">
          {rawNumber(value)} <span className="font-sans text-[var(--console-faint)]">as reported</span>
        </p>
      ) : null}
      {hint ? <p className="text-[12px] text-[var(--console-faint)]">{hint}</p> : null}
    </div>
  );
}

/** A run is shown with the fact's formatting only if it was written as the same type. */
function typedRun(metric: SemanticMetric, run: SemanticMetricRun): boolean {
  return run.valueType === metric.valueType && run.value !== null && run.value !== undefined;
}

function History({ metric, runs }: { metric: SemanticMetric; runs: SemanticMetricRun[] }) {
  if (runs.length === 0) return null;
  const trend = isNumericValueType(metric.valueType)
    ? runs
        .filter((r) => r.status === "ok" && typedRun(metric, r) && typeof r.value === "number")
        .map((r) => r.value as number)
        .reverse()
    : [];

  return (
    <section className="overflow-hidden rounded-xl bg-[var(--console-surface)] shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--console-line)] px-4 py-2">
        <h2 className="text-[13px] font-semibold text-[var(--console-ink)]">Recent hydrations</h2>
        <span className="text-[11px] text-[var(--console-faint)]">
          {runs.length} stored
        </span>
      </div>
      {trend.length >= 2 ? (
        <div className="border-b border-[var(--console-line)] px-4 py-3">
          <Sparkline values={trend} label={`Trend of ${metric.name} over ${trend.length} runs`} />
          <p className="mt-1 text-[11px] text-[var(--console-faint)]">
            Last {trend.length} values, oldest to newest
          </p>
        </div>
      ) : null}
      <ul className="divide-y divide-[var(--console-line)]">
        {runs.slice(0, HISTORY_ROWS).map((run) => (
          <li key={run.id} className="px-4 py-2.5 text-[12px]">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="min-w-0 flex-1">
                <RunValue metric={metric} run={run} />
              </div>
              <span className="shrink-0 text-[var(--console-faint)]">
                <When iso={run.createdAt} /> · {run.hydratedBy}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RunValue({ metric, run }: { metric: SemanticMetric; run: SemanticMetricRun }) {
  if (run.status !== "ok") {
    return <span className="break-words text-red-600">{run.error || "error"}</span>;
  }
  if (!typedRun(metric, run)) {
    // Older runs (before types, or another type): plain text, wrapped.
    return (
      <span className="whitespace-pre-wrap break-words text-[var(--console-ink)]">
        {run.valueText || "ok"}
      </span>
    );
  }
  const label = formatFactDisplay(metric.valueType, run.value, metric.unit, metric.valueOptions);
  if (metric.valueType === "table" && isFactTable(run.value)) {
    return (
      <details>
        <summary className="cursor-pointer truncate text-[var(--console-ink)]">{label}</summary>
        <div className="mt-2">
          <FactTableView table={run.value} sortable={false} />
        </div>
      </details>
    );
  }
  return <span className="truncate text-[var(--console-ink)] tabular-nums">{label}</span>;
}
