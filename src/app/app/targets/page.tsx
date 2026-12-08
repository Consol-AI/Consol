import Link from "next/link";
import { Crosshair, Plus } from "lucide-react";
import { TargetProgressBar } from "@/components/targets/target-progress-bar";
import { buttonVariants } from "@/components/ui/button";
import { SpacePageHeader } from "@/components/workspace/space-page-header";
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
  const spaceName = workspace.id ? workspace.name : org.name;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SpacePageHeader
        spaceName={spaceName}
        crumbs={[
          { label: "Strategy", href: "/app/targets" },
          { label: "Targets" },
        ]}
        title="Targets"
        favoriteId="targets"
        description="Measurable outcomes this Space continuously moves toward — link a Fact, track progress, refresh objectives as conditions change."
        actions={
          <Link
            href="/app/targets/new"
            className={cn(buttonVariants({ size: "sm" }))}
          >
            <Plus className="size-3.5" />
            New target
          </Link>
        }
      />

      <div className="mx-auto w-full max-w-[880px] space-y-5 px-5 py-5 md:px-7 md:py-6">
        {targets.length === 0 ? (
          <div className="rounded-lg border border-border bg-card px-5 py-8 text-center">
            <Crosshair
              className="mx-auto size-8 text-primary"
              aria-hidden
            />
            <p className="mt-3 text-[14px] font-medium text-foreground">
              No targets in this Space yet
            </p>
            <p className="mt-1 text-[13px] text-muted-foreground">
              Define a measurable north star, then propose objectives that move
              you there.
            </p>
            <Link
              href="/app/targets/new"
              className={cn(
                buttonVariants({ size: "sm" }),
                "mt-4 inline-flex",
              )}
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
                  className="block rounded-lg border border-border bg-card px-4 py-4 transition hover:border-primary/40"
                  data-testid={`target-row-${t.id}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[15px] font-semibold text-foreground">
                        {t.title}
                      </p>
                      <p className="mt-0.5 text-[12px] text-muted-foreground">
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
                            : "bg-muted text-muted-foreground",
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
                    <p className="mt-2 text-[11px] text-primary">
                      Objective proposal awaiting confirm
                    </p>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
