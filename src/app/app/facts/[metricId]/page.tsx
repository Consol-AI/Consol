import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { FactEditor } from "@/components/facts/fact-editor";
import { HydrateFactButton } from "@/components/facts/hydrate-button";
import { requirePageViewer } from "@/lib/auth";
import { getMetric, listMetricRuns, metricValueLabel } from "@/lib/facts";
import { assertOrgAccess, ensureWorkspace } from "@/lib/factory";
import { formatRelativeTime } from "@/lib/issues/stage-meta";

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
  const runs = await listMetricRuns(metric.id, 10);
  const query = await searchParams;

  return (
    <div className="mx-auto w-full max-w-[760px] space-y-5 px-5 py-6 md:px-8 md:py-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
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
          <p className="mt-1 font-mono text-[12px] text-[var(--console-muted)]">
            {metric.key}
          </p>
          {query.saved ? (
            <p className="mt-2 text-[12px] text-[var(--console-muted)]">Saved.</p>
          ) : null}
        </div>
        {metric.sourceKind !== "manual" || metric.value != null ? (
          <HydrateFactButton metricId={metric.id} />
        ) : null}
      </div>

      <section className="rounded-xl bg-[var(--console-surface)] px-4 py-3 shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]">
        <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
          Current value
        </p>
        <p className="mt-1 font-mono text-[18px] font-semibold text-[var(--console-ink)]">
          {metricValueLabel(metric)}
        </p>
        <p className="mt-1 text-[12px] text-[var(--console-muted)]">
          {metric.asOf
            ? `As of ${metric.asOf}`
            : "No value yet — save a value or refresh the source."}
          {metric.hydratedAt
            ? ` · hydrated ${formatRelativeTime(metric.hydratedAt)}`
            : ""}
          {metric.nextRunAt ? ` · next run ${metric.nextRunAt}` : ""}
        </p>
        {metric.periodStart && metric.periodEnd ? (
          <p className="mt-1 text-[12px] text-[var(--console-muted)]">
            Period {metric.periodStart} – {metric.periodEnd}
            {metric.provenance.source ? ` · ${metric.provenance.source}` : ""}
          </p>
        ) : null}
        {metric.lastError ? (
          <p className="mt-2 text-[12px] text-red-600">{metric.lastError}</p>
        ) : null}
      </section>

      {metric.sourceKind === "connector" ? (
        <p className="text-[12px] text-[var(--console-muted)]">
          Synced by a connector — read-only here. Refresh queues a sync of{" "}
          {metric.connectorKey ? (
            <Link
              href={`/app/connectors/${metric.connectorKey}`}
              className="text-[var(--console-accent)] hover:underline"
            >
              {metric.provenance.source || metric.connectorKey}
            </Link>
          ) : (
            "its connector"
          )}
          .
        </p>
      ) : (
        <FactEditor metric={metric} />
      )}

      {runs.length > 0 ? (
        <section className="overflow-hidden rounded-xl bg-[var(--console-surface)] shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]">
          <div className="border-b border-[var(--console-line)] px-4 py-2">
            <h2 className="text-[13px] font-semibold text-[var(--console-ink)]">
              Recent hydrations
            </h2>
          </div>
          <ul className="divide-y divide-[var(--console-line)]">
            {runs.map((run) => (
              <li key={run.id} className="px-4 py-2.5 text-[12px]">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span
                    className={
                      run.status === "ok"
                        ? "text-[var(--console-ink)]"
                        : "text-red-600"
                    }
                  >
                    {run.status === "ok"
                      ? run.valueText || "ok"
                      : run.error || "error"}
                  </span>
                  <span className="text-[var(--console-faint)]">
                    {formatRelativeTime(run.createdAt)} · {run.hydratedBy}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
