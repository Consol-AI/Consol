import Link from "next/link";
import { Database, Plus } from "lucide-react";
import { HydrateAllFactsButton } from "@/components/facts/hydrate-button";
import { requirePageViewer } from "@/lib/auth";
import { listMetrics, metricValueLabel } from "@/lib/facts";
import { assertOrgAccess, ensureWorkspace } from "@/lib/factory";
import { formatRelativeTime } from "@/lib/issues/stage-meta";
import { cn } from "@/lib/utils";

export default async function FactsPage() {
  const viewer = await requirePageViewer();
  const org = await ensureWorkspace(viewer);
  if (!(await assertOrgAccess(org.id, viewer.sub))) return null;

  const metrics = await listMetrics(org.id);

  return (
    <div className="mx-auto w-full max-w-[760px] space-y-5 px-5 py-6 md:px-8 md:py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
            Facts
          </h1>
          <p className="mt-1 max-w-xl text-[13px] text-[var(--console-muted)]">
            A semantic layer of named figures agents treat as ground truth.
            Define what a metric means, hydrate it on a schedule or on demand,
            and Forge / stage agents will use the stored values instead of
            inventing numbers.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {metrics.some((m) => m.sourceKind !== "manual") ? (
            <HydrateAllFactsButton />
          ) : null}
          <Link
            href="/app/facts/new"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--console-ink)] px-2.5 text-[12px] font-medium text-white transition hover:bg-[var(--console-accent)]"
          >
            <Plus className="size-3.5" />
            New fact
          </Link>
        </div>
      </div>

      <section className="overflow-hidden rounded-xl bg-[var(--console-surface)] shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]">
        {metrics.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <Database className="mx-auto size-7 text-[var(--console-faint)]" aria-hidden />
            <p className="mt-3 text-[13px] font-medium text-[var(--console-ink)]">
              No facts yet
            </p>
            <p className="mx-auto mt-1 max-w-sm text-[12px] text-[var(--console-muted)]">
              Create a metric with a clear definition, then set a value manually
              or hydrate it from HTTP JSON on a schedule.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[var(--console-line)]">
            {metrics.map((metric) => (
              <li key={metric.id}>
                <Link
                  href={`/app/facts/${metric.id}`}
                  className="block px-4 py-3 transition hover:bg-[var(--console-hover)]"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-[14px] font-semibold tracking-tight text-[var(--console-ink)]">
                      {metric.name}
                      {!metric.enabled ? (
                        <span className="ml-2 text-[11px] font-normal text-[var(--console-faint)]">
                          disabled
                        </span>
                      ) : null}
                    </h3>
                    <p
                      className={cn(
                        "font-mono text-[13px]",
                        metric.lastError
                          ? "text-red-600"
                          : "text-[var(--console-ink)]",
                      )}
                    >
                      {metricValueLabel(metric)}
                    </p>
                  </div>
                  <p className="mt-0.5 text-[12px] text-[var(--console-muted)]">
                    <span className="font-mono">{metric.key}</span>
                    {metric.description ? ` · ${metric.description}` : ""}
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--console-faint)]">
                    {metric.sourceKind}
                    {metric.scheduleCron ? ` · cron ${metric.scheduleCron}` : ""}
                    {metric.hydratedAt
                      ? ` · hydrated ${formatRelativeTime(metric.hydratedAt)}`
                      : " · not hydrated yet"}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
