import Link from "next/link";
import { Briefcase, Columns3, List, Plus } from "lucide-react";
import { FlowControls } from "@/components/flow-controls";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { SpacePageHeader } from "@/components/workspace/space-page-header";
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

export type WorkView = "list" | "board";

function groupItems(items: OrganizationWorkItem[]) {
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

  const sections: { key: string; label: string; items: OrganizationWorkItem[] }[] =
    [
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

  return { groups, stopped, sections };
}

function ViewToggle({ view }: { view: WorkView }) {
  const tab = (active: boolean) =>
    cn(
      "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12px] transition-colors",
      active
        ? "bg-background font-medium text-foreground shadow-sm"
        : "text-muted-foreground hover:text-foreground",
    );

  return (
    <div
      className="inline-flex rounded-lg border border-border bg-muted/50 p-0.5"
      role="tablist"
      aria-label="Work view"
    >
      <Link
        href="/app/work?view=list"
        role="tab"
        aria-selected={view === "list"}
        className={tab(view === "list")}
        data-testid="work-view-list"
      >
        <List className="size-3.5" aria-hidden />
        List
      </Link>
      <Link
        href="/app/work?view=board"
        role="tab"
        aria-selected={view === "board"}
        className={tab(view === "board")}
        data-testid="work-view-board"
      >
        <Columns3 className="size-3.5" aria-hidden />
        Board
      </Link>
    </div>
  );
}

function EmptyWork() {
  return (
    <div className="animate-rise-delay mx-auto flex max-w-[520px] flex-col items-center rounded-lg border border-dashed border-border bg-card px-6 py-16 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-muted text-[var(--console-faint)]">
        <Briefcase className="size-5" aria-hidden />
      </span>
      <p className="mt-4 text-[14px] font-medium text-foreground">
        No running work yet
      </p>
      <p className="mt-1 max-w-sm text-[13px] text-muted-foreground">
        Pick a flow, fill in the required details, and Consol will open a job
        you can advance through its stages.
      </p>
      <Link href="/app/work/new" className="mt-5">
        <Button size="sm">
          <Plus className="size-3.5" />
          Start flow
        </Button>
      </Link>
    </div>
  );
}

function ListView({ items }: { items: OrganizationWorkItem[] }) {
  const { sections } = groupItems(items);

  return (
    <div className="animate-rise-delay mx-auto max-w-[1080px] space-y-4">
      {sections.map((section) => (
        <section
          key={section.key}
          className="overflow-hidden rounded-lg border border-border bg-card"
        >
          <header className="flex items-center justify-between border-b border-border bg-muted/40 px-4 py-2">
            <div className="flex items-center gap-2">
              <h2 className="text-[12px] font-semibold text-foreground">
                {section.label}
              </h2>
              <span className="text-[11px] text-[var(--console-faint)]">
                {section.items.length}
              </span>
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
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left">
              <thead>
                <tr className="border-b border-border text-[11px] uppercase tracking-[0.06em] text-[var(--console-faint)]">
                  <th className="px-4 py-2 font-medium">Name</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-3 py-2 font-medium">Flow</th>
                  <th className="px-3 py-2 font-medium">Updated</th>
                  <th className="w-10 px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {section.items.map((item) => {
                  const meta = stageMeta(item.stage_type);
                  return (
                    <tr
                      key={item.id}
                      className="border-b border-border last:border-0 hover:bg-muted/70"
                    >
                      <td className="px-4 py-2.5">
                        <Link
                          href={workItemHref(item)}
                          className="block min-w-0"
                        >
                          <p className="truncate text-[13px] font-medium tracking-tight text-foreground">
                            {item.title}
                          </p>
                        </Link>
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge
                          variant="outline"
                          className={cn("gap-1", meta.badgeClass)}
                        >
                          {item.stage_name}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 text-[12px] text-muted-foreground">
                        {item.process_name}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-[11px] text-[var(--console-faint)]">
                        {formatRelativeTime(item.updated_at)}
                      </td>
                      <td className="px-2 py-2.5">
                        <FlowControls
                          itemId={item.id}
                          status={item.status}
                          compact
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}

function BoardView({ items }: { items: OrganizationWorkItem[] }) {
  const { groups, stopped } = groupItems(items);
  const columns: { key: string; label: string; items: OrganizationWorkItem[] }[] =
    [
      ...ATTENTION_ORDER.filter((bucket) => bucket !== "done").map((bucket) => ({
        key: bucket,
        label: ATTENTION_LABELS[bucket],
        items: groups[bucket],
      })),
      ...(stopped.length
        ? [{ key: "stopped", label: "Stopped", items: stopped }]
        : []),
    ].filter((column) => column.items.length > 0 || column.key === "needs_you");

  return (
    <div
      className="animate-rise-delay flex gap-3 overflow-x-auto pb-2"
      data-testid="work-board"
    >
      {columns.map((column) => (
        <section
          key={column.key}
          className="flex w-[280px] shrink-0 flex-col rounded-lg border border-border bg-muted/30"
        >
          <header className="flex items-center justify-between gap-2 px-3 py-2.5">
            <h2 className="text-[12px] font-semibold text-foreground">
              {column.label}
            </h2>
            <span className="rounded-md bg-background px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground ring-1 ring-border">
              {column.items.length}
            </span>
          </header>
          <ul className="flex flex-1 flex-col gap-2 px-2 pb-2">
            {column.items.length === 0 ? (
              <li className="rounded-md border border-dashed border-border px-3 py-6 text-center text-[11px] text-[var(--console-faint)]">
                Empty
              </li>
            ) : (
              column.items.map((item) => {
                const meta = stageMeta(item.stage_type);
                return (
                  <li
                    key={item.id}
                    className="rounded-md border border-border bg-card p-3 shadow-sm"
                  >
                    <Link href={workItemHref(item)} className="block min-w-0">
                      <p className="line-clamp-2 text-[13px] font-medium tracking-tight text-foreground">
                        {item.title}
                      </p>
                      <p className="mt-1 truncate text-[11px] text-muted-foreground">
                        {item.process_name}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Badge
                          variant="outline"
                          className={cn("gap-1", meta.badgeClass)}
                        >
                          {item.stage_name}
                        </Badge>
                        <span className="text-[10px] text-[var(--console-faint)]">
                          {formatRelativeTime(item.updated_at)}
                        </span>
                      </div>
                    </Link>
                    <div className="mt-2 flex justify-end">
                      <FlowControls
                        itemId={item.id}
                        status={item.status}
                        compact
                      />
                    </div>
                  </li>
                );
              })
            )}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function WorkJobsList({
  items,
  spaceName,
  view = "list",
}: {
  items: OrganizationWorkItem[];
  spaceName: string;
  view?: WorkView;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SpacePageHeader
        spaceName={spaceName}
        crumbs={[
          { label: "Delivery", href: "/app/work" },
          { label: "Work" },
        ]}
        title="Work"
        favoriteId="work"
        description="Running jobs in this Space — list or board by attention."
        actions={
          <>
            <ViewToggle view={view} />
            <Link
              href="/app/work/new"
              className={cn(buttonVariants({ size: "sm" }), "shrink-0")}
            >
              <Plus className="size-3.5" />
              Start flow
            </Link>
          </>
        }
      />

      <div className="flex-1 overflow-auto px-5 py-5 md:px-7">
        {items.length === 0 ? (
          <EmptyWork />
        ) : view === "board" ? (
          <BoardView items={items} />
        ) : (
          <ListView items={items} />
        )}
      </div>
    </div>
  );
}
