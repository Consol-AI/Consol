import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { TargetEditor } from "@/components/targets/target-editor";
import { TargetObjectivesPanel } from "@/components/targets/target-objectives-panel";
import { TargetProgressBar } from "@/components/targets/target-progress-bar";
import { requirePageViewer } from "@/lib/auth";
import { assertOrgAccess, ensureWorkspace } from "@/lib/factory";
import { listMetrics } from "@/lib/facts";
import { getTarget, withProgress } from "@/lib/targets";
import { getWorkspaceProfileById } from "@/lib/workspace";

export default async function TargetDetailPage({
  params,
}: {
  params: Promise<{ targetId: string }>;
}) {
  const viewer = await requirePageViewer();
  const org = await ensureWorkspace(viewer);
  if (!(await assertOrgAccess(org.id, viewer.sub))) return null;

  const { targetId } = await params;
  const target = await getTarget(org.id, targetId);
  if (!target) notFound();

  const [enriched, metrics, profile] = await Promise.all([
    withProgress(target),
    listMetrics(org.id),
    getWorkspaceProfileById(target.workspaceId),
  ]);

  const facts = metrics.map((m) => ({
    id: m.id,
    key: m.key,
    name: m.name,
    unit: m.unit,
    valueText: m.valueText,
  }));

  return (
    <div className="mx-auto w-full max-w-[760px] space-y-5 px-5 py-6 md:px-8 md:py-8">
      <div>
        <Link
          href="/app/targets"
          className="inline-flex items-center gap-1.5 text-[12px] text-[var(--console-faint)] transition hover:text-[var(--console-accent)]"
        >
          <ArrowLeft className="size-3" />
          Targets
        </Link>
        <h1
          className="mt-2 text-[22px] font-semibold tracking-tight text-[var(--console-ink)]"
          data-testid="target-detail-title"
        >
          {enriched.title}
        </h1>
        {enriched.description ? (
          <p className="mt-1 text-[13px] text-[var(--console-muted)]">
            {enriched.description}
          </p>
        ) : null}
      </div>

      <section className="rounded-xl bg-[var(--console-surface)] px-5 py-5 ring-1 ring-[var(--console-line)]">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
              Progress
            </p>
            <p className="mt-1 text-[15px] font-medium text-[var(--console-ink)]">
              {enriched.progress.summary}
            </p>
            {enriched.progress.metricName && enriched.metricKey ? (
              <p className="mt-0.5 text-[12px] text-[var(--console-muted)]">
                Fact:{" "}
                <Link
                  href={
                    enriched.metricId
                      ? `/app/facts/${enriched.metricId}`
                      : "/app/facts"
                  }
                  className="text-[var(--console-accent)] hover:underline"
                >
                  {enriched.progress.metricName}
                </Link>
              </p>
            ) : null}
          </div>
          {enriched.deadline ? (
            <p className="text-[12px] text-[var(--console-faint)]">
              Deadline {enriched.deadline}
            </p>
          ) : null}
        </div>
        <TargetProgressBar
          className="mt-3"
          ratio={enriched.progress.ratio}
          achieved={enriched.progress.achieved}
        />
      </section>

      <TargetObjectivesPanel
        target={enriched}
        workspaceObjectives={profile?.objectives ?? []}
      />

      <section className="rounded-xl bg-[var(--console-surface)] px-5 py-5 ring-1 ring-[var(--console-line)]">
        <h2 className="text-[15px] font-semibold text-[var(--console-ink)]">
          Edit target
        </h2>
        <div className="mt-3">
          <TargetEditor facts={facts} target={enriched} />
        </div>
      </section>
    </div>
  );
}
