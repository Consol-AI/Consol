import Link from "next/link";
import { Briefcase, Plus } from "lucide-react";
import { FlowControls } from "@/components/flow-controls";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  ATTENTION_LABELS,
  ATTENTION_ORDER,
  classifyAttention,
  type AttentionBucket,
} from "@/lib/issues/attention";
import { formatRelativeTime, stageMeta } from "@/lib/issues/stage-meta";
import type { OrganizationWorkItem } from "@/lib/factory";
import { workItemHref } from "@/lib/work-links";
import { cn } from "@/lib/utils";

export function WorkJobsList({ items }: { items: OrganizationWorkItem[] }) {
  const groups: Record<AttentionBucket, OrganizationWorkItem[]> = {
    needs_you: [],
    failed: [],
    agents_working: [],
    waiting: [],
    done: [],
  };
  const stopped: OrganizationWorkItem[] = [];
  for (const item of items) {
    // The shared rule files stopped items under "done"; Work lists them apart.
    if (item.status === "stopped") stopped.push(item);
    else groups[classifyAttention(item)].push(item);
  }

  const sections: { key: string; label: string; items: OrganizationWorkItem[] }[] = [
    ...ATTENTION_ORDER.filter(
      (bucket) => bucket !== "done" && groups[bucket].length > 0,
    ).map((bucket) => ({
      key: bucket,
      label: ATTENTION_LABELS[bucket],
      items: groups[bucket],
    })),
    ...(stopped.length
      ? [{ key: "stopped", label: "Stopped", items: stopped }]
      : []),
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-border bg-background/90 px-5 py-3 backdrop-blur-md md:px-7">
        <div className="animate-rise min-w-0">
          <p className="text-[11px] font-medium text-[var(--console-faint)]">
            Workspace
          </p>
          <div className="mt-0.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="text-[18px] font-semibold tracking-tight text-foreground">
              Work
            </h1>
            <p className="max-w-xl text-[12px] text-muted-foreground">
              Running jobs across the workspace — see where you are needed, then
              start a flow with the context it requires.
            </p>
          </div>
        </div>
        <Link
          href="/app/work/new"
          className={cn(buttonVariants({ size: "sm" }), "animate-rise shrink-0")}
        >
          <Plus className="size-3.5" />
          Start flow
        </Link>
      </header>

      <div className="flex-1 overflow-auto px-5 py-5 md:px-7">
        {items.length === 0 ? (
          <div className="animate-rise-delay mx-auto flex max-w-[520px] flex-col items-center rounded-lg border border-dashed border-border bg-card px-6 py-16 text-center">
            <span className="flex size-12 items-center justify-center rounded-full bg-muted text-[var(--console-faint)]">
              <Briefcase className="size-5" aria-hidden />
            </span>
            <p className="mt-4 text-[14px] font-medium text-foreground">
              No running work yet
            </p>
            <p className="mt-1 max-w-sm text-[13px] text-muted-foreground">
              Pick a flow, fill in the required details, and Consol will open a
              job you can advance through its stages.
            </p>
            <Link href="/app/work/new" className="mt-5">
              <Button size="sm">
                <Plus className="size-3.5" />
                Start flow
              </Button>
            </Link>
          </div>
        ) : (
          <div className="animate-rise-delay mx-auto max-w-[920px] space-y-4">
            {sections.map((section) => (
              <section
                key={section.key}
                className="overflow-hidden rounded-lg border border-border bg-card"
              >
                <header className="flex items-center justify-between border-b border-border bg-muted/40 px-4 py-2.5">
                  <div>
                    <h2 className="text-[13px] font-semibold text-foreground">
                      {section.label}
                    </h2>
                    <p className="text-[11px] text-[var(--console-faint)]">
                      {section.items.length}{" "}
                      {section.items.length === 1 ? "job" : "jobs"}
                    </p>
                  </div>
                  {section.key === "needs_you" ? (
                    <Badge
                      variant="secondary"
                      className="bg-accent text-accent-foreground"
                    >
                      Action needed
                    </Badge>
                  ) : section.key === "failed" ? (
                    <Badge variant="destructive">Retry or stop</Badge>
                  ) : null}
                </header>
                <ul className="divide-y divide-border">
                  {section.items.map((item) => {
                    const meta = stageMeta(item.stage_type);
                    return (
                      <li
                        key={item.id}
                        className="flex items-center gap-2 pr-3 transition-colors hover:bg-muted/70"
                      >
                        <Link
                          href={workItemHref(item)}
                          className="block min-w-0 flex-1 px-4 py-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="truncate text-[13px] font-medium tracking-tight text-foreground">
                                {item.title}
                              </p>
                              <p className="mt-0.5 text-[12px] text-muted-foreground">
                                {item.process_name}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge
                                variant="outline"
                                className={cn("gap-1", meta.badgeClass)}
                              >
                                {item.stage_name}
                              </Badge>
                              <span className="text-[11px] text-[var(--console-faint)]">
                                {formatRelativeTime(item.updated_at)}
                              </span>
                            </div>
                          </div>
                        </Link>
                        <FlowControls
                          itemId={item.id}
                          status={item.status}
                          compact
                        />
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
