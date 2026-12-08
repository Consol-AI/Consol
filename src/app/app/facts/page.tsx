import Link from "next/link";
import { AlertTriangle, Database, Plus } from "lucide-react";
import { CopyButton } from "@/components/facts/copy-button";
import {
  HydrateAllFactsButton,
  SyncConnectorButton,
} from "@/components/facts/hydrate-button";
import { buttonVariants } from "@/components/ui/button";
import { SpacePageHeader } from "@/components/workspace/space-page-header";
import { requirePageViewer } from "@/lib/auth";
import { getConnectorHealth } from "@/lib/connectors/health";
import type { ConnectorHealth } from "@/lib/connectors/types";
import { listMetrics, metricValueLabel } from "@/lib/facts";
import {
  formatDay,
  formatPeriod,
  groupFacts,
  ownPeriod,
  periodDays,
  stripWindowSuffix,
  type FactGroup,
} from "@/lib/facts/display";
import type { SemanticMetric } from "@/lib/facts/types";
import { valueTypeHint } from "@/lib/facts/value-types";
import { assertOrgAccess, ensureWorkspace } from "@/lib/factory";
import { formatRelativeTime } from "@/lib/issues/stage-meta";
import { resolveActiveWorkspace } from "@/lib/workspace";
import { cn } from "@/lib/utils";

const SECTION_TITLES = {
  summary: "Summary",
  breakdown: "Breakdowns",
  detail: "Details",
} as const;

async function connectorHealthByKey(organizationId: string): Promise<Map<string, ConnectorHealth>> {
  try {
    const health = await getConnectorHealth(organizationId);
    return new Map(health.map((h) => [h.key, h]));
  } catch (error) {
    // Health is decoration here; never fail the Facts page over it.
    console.warn("[facts] could not load connector health", error);
    return new Map();
  }
}

function latest(values: (string | null)[]): string | null {
  return values.filter((v): v is string => Boolean(v)).sort().at(-1) ?? null;
}

export default async function FactsPage() {
  const viewer = await requirePageViewer();
  const org = await ensureWorkspace(viewer);
  if (!(await assertOrgAccess(org.id, viewer.sub))) return null;

  const [metrics, health, active] = await Promise.all([
    listMetrics(org.id),
    connectorHealthByKey(org.id),
    resolveActiveWorkspace({
      organizationId: org.id,
      actorSub: viewer.sub,
    }),
  ]);
  const groups = groupFacts(
    metrics,
    new Map([...health.values()].map((h) => [h.key, h.name])),
  );
  const spaceName = active.id ? active.name : org.name;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SpacePageHeader
        spaceName={spaceName}
        crumbs={[
          { label: "Strategy", href: "/app/facts" },
          { label: "Facts" },
        ]}
        title="Facts"
        favoriteId="facts"
        description="Named figures agents treat as ground truth. Each fact has a type that decides how it is checked and written into prompts."
        actions={
          <Link
            href="/app/facts/new"
            className={cn(buttonVariants({ size: "sm" }))}
          >
            <Plus className="size-3.5" />
            New fact
          </Link>
        }
      />

      <div className="mx-auto w-full max-w-[880px] space-y-5 px-5 py-5 md:px-7 md:py-6">
      {groups.length === 0 ? (
        <section className="rounded-xl bg-[var(--console-surface)] px-6 py-10 text-center shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]">
          <Database className="mx-auto size-7 text-[var(--console-faint)]" aria-hidden />
          <p className="mt-3 text-[13px] font-medium text-[var(--console-ink)]">No facts yet</p>
          <p className="mx-auto mt-1 max-w-sm text-[12px] text-[var(--console-muted)]">
            Create a metric with a clear definition, then set a value manually
            or hydrate it from HTTP JSON on a schedule — or connect a data
            source under Connectors.
          </p>
        </section>
      ) : (
        groups.map((group) => (
          <FactGroupSection
            key={group.id}
            group={group}
            health={group.connectorKey ? (health.get(group.connectorKey) ?? null) : null}
          />
        ))
      )}
      </div>
    </div>
  );
}

function GroupStatus({ health }: { health: ConnectorHealth | null }) {
  if (!health) return null;
  const tone =
    health.state === "connected"
      ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
      : health.state === "error"
        ? "bg-red-50 text-red-700 ring-red-200"
        : "bg-amber-50 text-amber-700 ring-amber-200";
  const label =
    health.state === "not_connected" ? "not connected" : health.syncing ? "syncing" : health.state;
  return (
    <span
      title={health.error?.message}
      className={cn("rounded-full px-1.5 py-px text-[10px] font-medium uppercase tracking-[0.04em] ring-1", tone)}
    >
      {label}
    </span>
  );
}

function FactGroupSection({
  group,
  health,
}: {
  group: FactGroup;
  health: ConnectorHealth | null;
}) {
  const days = group.period ? periodDays(group.period.start, group.period.end) : null;
  const syncedAt = health?.lastSuccessAt ?? latest(group.metrics.map((m) => m.hydratedAt));
  const dataThrough = health?.dataThrough ?? group.period?.end ?? null;
  const canHydrateAll =
    group.kind === "workspace" &&
    group.metrics.some((m) => m.sourceKind === "http" || m.sourceKind === "static");

  return (
    <section
      aria-labelledby={`${group.id}-title`}
      className="overflow-hidden rounded-xl bg-[var(--console-surface)] shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]"
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--console-line)] px-4 py-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={`${group.id}-title`} className="text-[15px] font-semibold tracking-tight text-[var(--console-ink)]">
              {group.connectorKey ? (
                <Link href={`/app/connectors/${group.connectorKey}`} className="hover:text-[var(--console-accent)]">
                  {group.name}
                </Link>
              ) : (
                group.name
              )}
            </h2>
            <GroupStatus health={health} />
            <span className="text-[11px] text-[var(--console-faint)]">
              {group.metrics.length} fact{group.metrics.length === 1 ? "" : "s"}
            </span>
          </div>
          {group.kind === "connector" ? (
            <p className="mt-0.5 text-[12px] text-[var(--console-muted)]">
              {group.period ? formatPeriod(group.period.start, group.period.end) : "No period"}
              {dataThrough ? ` · Data through ${formatDay(dataThrough)}` : ""}
              {syncedAt ? ` · synced ${formatRelativeTime(syncedAt)}` : ""}
            </p>
          ) : (
            <p className="mt-0.5 text-[12px] text-[var(--console-muted)]">
              Defined in Consol: set by hand, a static value, or HTTP JSON.
            </p>
          )}
        </div>
        {group.connectorKey ? (
          <SyncConnectorButton connectorKey={group.connectorKey} />
        ) : canHydrateAll ? (
          <HydrateAllFactsButton />
        ) : null}
      </header>

      {(["summary", "breakdown", "detail"] as const).map((section) =>
        group.sections[section].length ? (
          <div key={section} className="border-b border-[var(--console-line)] px-4 py-3 last:border-b-0">
            <h3 className="mb-2 text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
              {SECTION_TITLES[section]}
            </h3>
            {section === "summary" ? (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {group.sections.summary.map((metric) => (
                  <SummaryCard key={metric.id} metric={metric} group={group} days={days} />
                ))}
              </div>
            ) : (
              <ul className="-mx-2 divide-y divide-[var(--console-line)]">
                {group.sections[section].map((metric) => (
                  <FactRow key={metric.id} metric={metric} group={group} days={days} />
                ))}
              </ul>
            )}
          </div>
        ) : null,
      )}
    </section>
  );
}

function ErrorBadge({ metric }: { metric: SemanticMetric }) {
  // Only a badge when a good value is still shown; otherwise the value slot
  // already reads "Error: …".
  if (!metric.lastError || metric.value === null || metric.value === undefined) return null;
  return (
    <span
      title={metric.lastError}
      className="inline-flex items-center gap-1 rounded-full bg-red-50 px-1.5 py-px text-[10px] font-medium text-red-700 ring-1 ring-red-200"
    >
      <AlertTriangle className="size-3" aria-hidden />
      Last refresh failed{metric.hydratedAt ? ` · ${formatRelativeTime(metric.hydratedAt)}` : ""}
    </span>
  );
}

function FactMeta({ metric, group }: { metric: SemanticMetric; group: FactGroup }) {
  const period = ownPeriod(metric, group);
  const bits = [
    !metric.enabled ? "disabled" : "",
    period ? formatPeriod(period.start, period.end) : "",
    group.kind === "workspace"
      ? [
          metric.sourceKind,
          metric.scheduleCron ? `cron ${metric.scheduleCron}` : "",
          metric.hydratedAt ? `updated ${formatRelativeTime(metric.hydratedAt)}` : "no value yet",
        ]
          .filter(Boolean)
          .join(" · ")
      : "",
  ].filter(Boolean);
  if (bits.length === 0) return null;
  return <p className="mt-0.5 truncate text-[11px] text-[var(--console-faint)]">{bits.join(" · ")}</p>;
}

function SummaryCard({
  metric,
  group,
  days,
}: {
  metric: SemanticMetric;
  group: FactGroup;
  days: number | null;
}) {
  const hasValue = metric.value !== null && metric.value !== undefined;
  const hint = valueTypeHint(metric.valueType, metric.valueOptions);
  const name = ownPeriod(metric, group) ? metric.name : stripWindowSuffix(metric.name, days);
  return (
    <Link
      href={`/app/facts/${metric.id}`}
      title={metric.description || metric.key}
      className="block rounded-lg bg-[var(--console-panel)] px-3 py-2.5 ring-1 ring-[var(--console-line)] transition hover:ring-[var(--console-accent)]"
    >
      <p className="truncate text-[12px] text-[var(--console-muted)]">{name}</p>
      <p
        className={cn(
          "mt-0.5 truncate text-[20px] font-semibold tabular-nums tracking-tight",
          hasValue ? "text-[var(--console-ink)]" : metric.lastError ? "text-[13px] text-red-600" : "text-[var(--console-faint)]",
        )}
      >
        {metricValueLabel(metric)}
      </p>
      {hint ? <p className="truncate text-[11px] text-[var(--console-faint)]">{hint}</p> : null}
      <ErrorBadge metric={metric} />
      <FactMeta metric={metric} group={group} />
    </Link>
  );
}

function FactRow({
  metric,
  group,
  days,
}: {
  metric: SemanticMetric;
  group: FactGroup;
  days: number | null;
}) {
  const hasValue = metric.value !== null && metric.value !== undefined;
  const name = ownPeriod(metric, group) ? metric.name : stripWindowSuffix(metric.name, days);
  const copyable = metric.valueType === "identifier" && typeof metric.value === "string";
  return (
    <li className="flex items-center gap-1 px-2">
      <Link
        href={`/app/facts/${metric.id}`}
        title={metric.description || metric.key}
        className="block min-w-0 flex-1 rounded-md py-2 transition hover:text-[var(--console-accent)]"
      >
        <div className="flex min-w-0 items-baseline justify-between gap-3">
          <span className="shrink-0 text-[13px] font-medium text-[var(--console-ink)]">{name}</span>
          <span
            className={cn(
              "min-w-0 truncate text-right text-[12px]",
              metric.valueType === "identifier" && "font-mono",
              hasValue ? "text-[var(--console-ink)]" : metric.lastError ? "text-red-600" : "text-[var(--console-faint)]",
            )}
          >
            {metricValueLabel(metric)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ErrorBadge metric={metric} />
        </div>
        <FactMeta metric={metric} group={group} />
      </Link>
      {copyable ? <CopyButton text={metric.value as string} label="Copy value" /> : null}
    </li>
  );
}
