import Link from "next/link";
import { Crosshair, Plus } from "lucide-react";
import { TargetProgressBar } from "@/components/targets/target-progress-bar";
import { requirePageViewer } from "@/lib/auth";
import { assertOrgAccess, ensureWorkspace } from "@/lib/factory";
import { listTargetsWithProgress } from "@/lib/targets";
import { resolveActiveWorkspace } from "@/lib/workspace";
import { cn } from "@/lib/utils";

const STATUS_LABEL: Record<string, string> = {
  active: "Active",
  achieved: "Achieved",
  paused: "Paused",
  archived: "Archived",
};

export default async function TargetsPage() {
  const viewer = await requirePageViewer();
  const org = await ensureWorkspace(viewer);
  if (!(await assertOrgAccess(org.id, viewer.sub))) return null;

  const workspace = await resolveActiveWorkspace({
    organizationId: org.id,
    actorSub: viewer.sub,
  });
  const targets = await listTargetsWithProgress(workspace.id);

  return (
    <div className="mx-auto w-full max-w-[880px] space-y-5 px-5 py-6 md:px-8 md:py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
            Targets
          </h1>
          <p className="mt-1 max-w-xl text-[13px] text-[var(--console-muted)]">
            Measurable outcomes the factory continuously moves toward — e.g.
            get to 100 users. Link a Fact, track progress, and let AI refresh
            objectives as conditions change.
          </p>
        </div>
        <Link
          href="/app/targets/new"
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-2.5 text-[12px] font-medium text-primary-foreground transition hover:bg-[var(--console-accent-hover)]"
        >
          <Plus className="size-3.5" />
          New target
        </Link>
      </div>

      {targets.length === 0 ? (
        <div className="rounded-xl bg-[var(--console-surface)] px-5 py-8 text-center ring-1 ring-[var(--console-line)]">
          <Crosshair
            className="mx-auto size-8 text-[var(--console-accent)]"
            aria-hidden
          />
          <p className="mt-3 text-[14px] font-medium text-[var(--console-ink)]">
            No targets yet
          </p>
          <p className="mt-1 text-[13px] text-[var(--console-muted)]">
            Define a measurable north star, then propose objectives that move
            you there.
          </p>
          <Link
            href="/app/targets/new"
            className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-[12px] font-medium text-primary-foreground hover:bg-[var(--console-accent-hover)]"
          >
            Create a target
          </Link>
        </div>
      ) : (
        <ul className="space-y-3">
          {targets.map((t) => (
            <li key={t.id}>
              <Link
                href={`/app/targets/${t.id}`}
                className="block rounded-xl bg-[var(--console-surface)] px-4 py-4 ring-1 ring-[var(--console-line)] transition hover:ring-[var(--console-accent)]"
                data-testid={`target-row-${t.id}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-[var(--console-ink)]">
                      {t.title}
                    </p>
                    <p className="mt-0.5 text-[12px] text-[var(--console-muted)]">
                      {t.progress.summary}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "rounded-md px-2 py-0.5 text-[11px] font-medium",
                      t.status === "achieved"
                        ? "bg-emerald-50 text-emerald-800"
                        : t.status === "paused"
                          ? "bg-amber-50 text-amber-900"
                          : "bg-white text-[var(--console-muted)] ring-1 ring-[var(--console-line)]",
                    )}
                  >
                    {STATUS_LABEL[t.status] ?? t.status}
                  </span>
                </div>
                <TargetProgressBar
                  className="mt-3"
                  ratio={t.progress.ratio}
                  achieved={t.progress.achieved}
                />
                {t.proposedObjectives?.length ? (
                  <p className="mt-2 text-[11px] text-[var(--console-accent)]">
                    Objective proposal awaiting confirm
                  </p>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
