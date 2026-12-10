import Link from "next/link";
import type { ReactNode } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  Bot,
  CheckCircle2,
  CircleDot,
  GitPullRequest,
  MessageSquareText,
  Plug,
  Plus,
  ShieldCheck,
  Users,
  Workflow,
  XCircle,
} from "lucide-react";
import { Elapsed } from "@/components/elapsed";
import { CapabilityPacksSection } from "@/components/home/capability-packs";
import { HomeQuickStart } from "@/components/home/home-quick-start";
import { WorkspaceSetupCta } from "@/components/home/workspace-setup-cta";
import { LiveDot } from "@/components/live-dot";
import { LiveRefresh } from "@/components/live-refresh";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import type { AttentionRow } from "@/lib/factory";
import type {
  HomeActivity,
  HomeFailedItem,
  HomeInProgressItem,
  HomeOverview as Overview,
  HomeProposal,
  HomeSession,
} from "@/lib/home/overview";
import { describeActivity, statusLine } from "@/lib/home/status";
import { formatRelativeTime } from "@/lib/issues/stage-meta";
import type { PackStatus } from "@/lib/packs/types";
import type { WorkspaceSetupStatus } from "@/lib/workspace/types";
import { workItemHref } from "@/lib/work-links";
import { cn } from "@/lib/utils";

/** Poll pace while nothing is running: Home also re-checks on tab focus. */
const IDLE_REFRESH_MS = 30_000;

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

function ago(iso: string) {
  return formatRelativeTime(iso).replace(" ago", "");
}

export function HomeOverview({
  organizationId,
  orgName,
  overview,
  packStatuses = [],
  workspaceSetupStatus = "none",
  workspaceName,
}: {
  organizationId: string;
  orgName: string;
  overview: Overview;
  packStatuses?: PackStatus[];
  workspaceSetupStatus?: WorkspaceSetupStatus;
  workspaceName?: string;
}) {
  const { counts } = overview;
  const workspaceReady = workspaceSetupStatus === "ready";
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <LiveRefresh
        organizationId={organizationId}
        active={overview.live.active}
        stamp={overview.live.stamp}
        idleIntervalMs={IDLE_REFRESH_MS}
      />
      <header className="sticky top-0 z-10 border-b border-border bg-background/90 px-5 py-3 backdrop-blur-md md:px-7">
        <div className="mx-auto flex w-full max-w-[1120px] flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-[var(--console-faint)]">
              {workspaceName ? `${workspaceName} · ${orgName}` : orgName}
            </p>
            <div className="mt-0.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h1 className="text-[18px] font-semibold tracking-tight text-foreground">
                Home
              </h1>
              <p
                className="text-[12px] text-muted-foreground"
                data-testid="home-status"
              >
                {statusLine(counts)}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {workspaceReady ? (
              <Link
                href="/app/workspace"
                className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
              >
                Project
              </Link>
            ) : (
              <Link
                href="/app/workspace/setup"
                className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
              >
                Set up project
              </Link>
            )}
            <Link
              href="/app/meetings/new"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              <Users className="size-3.5" aria-hidden />
              AI meeting
            </Link>
            <Link
              href="/app/new"
              className={cn(buttonVariants({ size: "sm" }))}
            >
              <Plus className="size-3.5" aria-hidden />
              New
            </Link>
            <Link
              href="/app/room"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              <MessageSquareText className="size-3.5" aria-hidden />
              Workspace Room
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-5 px-5 py-5 md:px-7 md:py-6">
        <div className="animate-rise">
          <HomeQuickStart />
        </div>

        {!workspaceReady ? <WorkspaceSetupCta /> : null}

        {workspaceReady && packStatuses.length > 0 ? (
          <CapabilityPacksSection statuses={packStatuses} />
        ) : null}

        {overview.isEmpty ? (
          <Onboarding workspaceReady={workspaceReady} />
        ) : (
          <div className="animate-rise-delay grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="flex min-w-0 flex-col gap-5">
              <NeedsYou overview={overview} />
              <InProgress
                items={overview.inProgress}
                total={Math.max(
                  counts.agentsWorking,
                  overview.inProgress.length,
                )}
              />
            </div>
            <div className="flex min-w-0 flex-col gap-5">
              <RecentSessions sessions={overview.sessions} />
              <RecentActivity entries={overview.activity} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Panel({
  title,
  subtitle,
  action,
  children,
  className,
}: {
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "overflow-hidden rounded-lg border border-border bg-card shadow-none",
        className,
      )}
    >
      <header className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-4 py-2.5">
        <div className="min-w-0">
          <h2 className="text-[13px] font-semibold text-foreground">{title}</h2>
          {subtitle ? (
            <p className="text-[11px] text-[var(--console-faint)]">{subtitle}</p>
          ) : null}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function ViewAll({ href, label = "View all" }: { href: string; label?: string }) {
  return (
    <Link
      href={href}
      className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-primary hover:text-[var(--console-accent-hover)]"
    >
      {label}
      <ArrowUpRight className="size-3" aria-hidden />
    </Link>
  );
}

function Group({
  label,
  total,
  shown,
  href,
  tone,
  children,
}: {
  label: string;
  total: number;
  shown: number;
  href: string;
  tone: "amber" | "red" | "accent";
  children: ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center justify-between gap-3 bg-muted/50 px-4 py-1.5">
        <p
          className={cn(
            "text-[10px] font-semibold uppercase tracking-[0.06em]",
            tone === "amber" && "text-amber-700",
            tone === "red" && "text-red-700",
            tone === "accent" && "text-primary",
          )}
        >
          {label} · {total}
        </p>
        {total > shown ? (
          <ViewAll href={href} label={`View all ${total}`} />
        ) : null}
      </div>
      <ul className="divide-y divide-border">{children}</ul>
    </div>
  );
}

function Row({
  href,
  icon,
  title,
  meta,
  aside,
  detail,
}: {
  href: string;
  icon: ReactNode;
  title: string;
  meta: ReactNode;
  aside?: ReactNode;
  detail?: ReactNode;
}) {
  return (
    <li>
      <Link
        href={href}
        className="flex items-start gap-3 px-4 py-2.5 transition-colors hover:bg-muted/70"
      >
        <span className="mt-0.5 shrink-0">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-foreground">
            {title}
          </span>
          <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
            {meta}
          </span>
          {detail}
        </span>
        {aside ? (
          <span className="shrink-0 text-[11px] text-[var(--console-faint)]">
            {aside}
          </span>
        ) : null}
      </Link>
    </li>
  );
}

function NeedsYou({ overview }: { overview: Overview }) {
  const { counts } = overview;
  const total = counts.needsYou + counts.failed + counts.proposals;
  return (
    <Panel
      title="Needs you"
      subtitle={
        total === 0
          ? "Nothing is waiting on a person right now"
          : "Decisions, failed work and proposals to confirm"
      }
      action={<ViewAll href="/app/work" label="Work" />}
    >
      {total === 0 ? (
        <div className="flex items-center gap-2 px-4 py-6 text-[12px] text-muted-foreground">
          <CheckCircle2 className="size-4 text-emerald-600" aria-hidden />
          You&apos;re all caught up.
        </div>
      ) : (
        <div className="divide-y divide-border">
          {counts.failed > 0 ? (
            <Group
              label="Failed"
              total={counts.failed}
              shown={overview.failed.length}
              href="/app/work"
              tone="red"
            >
              {overview.failed.map((item) => (
                <FailedRow key={item.id} item={item} />
              ))}
            </Group>
          ) : null}
          {counts.needsYou > 0 ? (
            <Group
              label="Waiting on a decision or meeting"
              total={counts.needsYou}
              shown={overview.needsYou.length}
              href="/app/work"
              tone="amber"
            >
              {overview.needsYou.map((item) => (
                <GateRow key={item.id} item={item} />
              ))}
            </Group>
          ) : null}
          {counts.proposals > 0 ? (
            <Group
              label="Proposals to confirm"
              total={counts.proposals}
              shown={overview.proposals.length}
              href="/app/sessions"
              tone="accent"
            >
              {overview.proposals.map((proposal) => (
                <ProposalRow key={proposal.id} proposal={proposal} />
              ))}
            </Group>
          ) : null}
        </div>
      )}
    </Panel>
  );
}

function GateRow({ item }: { item: AttentionRow }) {
  const meeting =
    item.template_key === "ai-meeting" ||
    /meeting/i.test(item.stage_name) ||
    /meeting/i.test(item.stage_key);
  return (
    <Row
      href={workItemHref(item)}
      icon={
        meeting ? (
          <Users className="size-4 text-teal-700" aria-hidden />
        ) : (
          <ShieldCheck className="size-4 text-amber-600" aria-hidden />
        )
      }
      title={item.title}
      meta={`${item.process_name} · ${item.stage_name}`}
      aside={meeting ? `meeting ${ago(item.updated_at)}` : `waiting ${ago(item.updated_at)}`}
    />
  );
}

function FailedRow({ item }: { item: HomeFailedItem }) {
  return (
    <Row
      href={workItemHref(item)}
      icon={<AlertTriangle className="size-4 text-red-600" aria-hidden />}
      title={item.title}
      meta={`${item.process_name} · ${item.stage_name} failed`}
      aside={ago(item.failed_at)}
      detail={
        item.error ? (
          <span className="mt-1 block truncate rounded bg-red-50 px-1.5 py-0.5 font-mono text-[11px] text-red-700">
            {item.error}
          </span>
        ) : null
      }
    />
  );
}

function ProposalRow({ proposal }: { proposal: HomeProposal }) {
  return (
    <Row
      href={`/app/sessions/${proposal.session_id}`}
      icon={
        proposal.kind === "work" ? (
          <Workflow
            className="size-4 text-primary"
            aria-hidden
          />
        ) : (
          <BookOpen
            className="size-4 text-primary"
            aria-hidden
          />
        )
      }
      title={proposal.title}
      meta={`${proposal.detail} · in “${proposal.session_title}”`}
      aside={ago(proposal.created_at)}
    />
  );
}

function InProgress({
  items,
  total,
}: {
  items: HomeInProgressItem[];
  total: number;
}) {
  return (
    <Panel
      title="In progress"
      subtitle={
        total === 0
          ? "No agents are working right now"
          : `${plural(total, "item")} with agents`
      }
      action={
        total > items.length ? (
          <ViewAll href="/app/work" label={`View all ${total}`} />
        ) : null
      }
    >
      {items.length === 0 ? (
        <p className="px-4 py-6 text-[12px] text-muted-foreground">
          Agent stages and coding-agent runs show up here while they work.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex items-start gap-3 px-4 py-3 transition hover:bg-muted/70"
            >
              <span className="mt-1 shrink-0 text-primary">
                <LiveDot />
              </span>
              <Link href={workItemHref(item)} className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-foreground">
                  {item.title}
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                  {item.process_name} · {item.stage_name}
                  {item.provider ? ` · ${item.provider}` : ""}
                  {item.branch ? ` · ${item.branch}` : ""}
                </span>
              </Link>
              <span className="flex shrink-0 items-center gap-2 text-[11px] text-[var(--console-faint)]">
                {item.pr_url ? (
                  <a
                    href={item.pr_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-0.5 font-medium text-primary hover:text-[var(--console-accent-hover)]"
                  >
                    <GitPullRequest className="size-3" aria-hidden />
                    PR
                  </a>
                ) : null}
                <Elapsed since={item.since} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function RecentSessions({ sessions }: { sessions: HomeSession[] }) {
  return (
    <Panel
      title="Recent topics"
      action={<ViewAll href="/app/sessions" label="All topics" />}
    >
      {sessions.length === 0 ? (
        <p className="px-4 py-6 text-[12px] text-muted-foreground">
          No topic threads yet. Use the Room above, or start deep-work from the
          sidebar.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {sessions.map((session) => (
            <li key={session.id}>
              <Link
                href={`/app/sessions/${session.id}`}
                className="flex items-center gap-2 px-4 py-2.5 transition hover:bg-muted/70"
              >
                <MessageSquareText
                  className="size-3.5 shrink-0 text-[var(--console-faint)]"
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate text-[12px] text-foreground">
                  {session.title}
                </span>
                {session.open_proposals > 0 ? (
                  <Badge className="h-5 shrink-0 border-transparent bg-accent px-1.5 text-[10px] text-primary">
                    To confirm
                  </Badge>
                ) : null}
                <span className="shrink-0 text-[11px] text-[var(--console-faint)]">
                  {ago(session.last_message_at)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function RecentActivity({ entries }: { entries: HomeActivity[] }) {
  return (
    <Panel title="Recent activity" subtitle="Across the workspace">
      {entries.length === 0 ? (
        <p className="px-4 py-6 text-[12px] text-muted-foreground">
          Stage results and agent runs appear here as flows progress.
        </p>
      ) : (
        <ol className="divide-y divide-border">
          {entries.map((entry) => {
            const { verb, tone } = describeActivity(entry);
            const Icon =
              entry.kind === "agent_run"
                ? Bot
                : tone === "bad"
                  ? XCircle
                  : tone === "good"
                    ? CheckCircle2
                    : CircleDot;
            return (
              <li key={`${entry.kind}:${entry.id}`}>
                <Link
                  href={workItemHref({ id: entry.work_item_id })}
                  className="flex items-start gap-2.5 px-4 py-2.5 transition hover:bg-muted/70"
                  title={entry.summary || undefined}
                >
                  <Icon
                    className={cn(
                      "mt-0.5 size-3.5 shrink-0",
                      tone === "good" && "text-emerald-600",
                      tone === "bad" && "text-red-600",
                      tone === "neutral" && "text-[var(--console-faint)]",
                    )}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] text-foreground">
                      <span className="font-medium">{entry.label}</span>{" "}
                      {verb}
                    </span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {entry.item_title} · {entry.process_name}
                    </span>
                  </span>
                  <span className="shrink-0 text-[11px] text-[var(--console-faint)]">
                    {ago(entry.at)}
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}

function Onboarding({ workspaceReady }: { workspaceReady: boolean }) {
  const steps = workspaceReady
    ? [
        {
          href: "/app/workspace",
          icon: Workflow,
          title: "Open your project",
          body: "Goals, targets, recommended agents and project connectors in one quiet place.",
        },
        {
          href: "/app#capability-packs",
          icon: MessageSquareText,
          title: "Pick a business outcome",
          body: "Grow traffic, win partners, ship changes, or read the numbers — Consol pairs the expertise.",
        },
        {
          href: "/app/connectors",
          icon: Plug,
          title: "Connect your tools",
          body: "Link GitHub and email, then attach them to the project that needs them.",
        },
      ]
    : [
        {
          href: "/app/workspace/setup",
          icon: Workflow,
          title: "Set up your project",
          body: "Describe goals → review recommended agents and connectors → confirm.",
        },
        {
          href: "/app/room",
          icon: MessageSquareText,
          title: "Open the Workspace Room",
          body: "Describe goals with Forge; confirmed decisions fill the shared Context Picture.",
        },
        {
          href: "/app/connectors",
          icon: Plug,
          title: "Connect your tools",
          body: "Link GitHub and email, then attach them to the project that needs them.",
        },
      ];
  return (
    <section
      className="animate-rise-delay rounded-lg border border-border bg-card px-5 py-6"
      data-testid="home-onboarding"
    >
      <h2 className="text-[15px] font-semibold text-foreground">
        Welcome to Consol
      </h2>
      <p className="mt-1 text-[12px] text-muted-foreground">
        {workspaceReady
          ? "Start from project goals, or pick an outcome and Consol pairs the agents and connectors."
          : "First set up a project with your goals so Consol can recommend agents and connectors — then work from Home."}
      </p>
      <ul className="mt-4 grid gap-3 md:grid-cols-3">
        {steps.map((step) => (
          <li key={step.href}>
            <Link
              href={step.href}
              className="flex h-full flex-col gap-1.5 rounded-md border border-border bg-background px-4 py-3.5 transition-colors hover:border-primary/40 hover:bg-muted/40"
            >
              <step.icon
                className="size-4 text-primary"
                aria-hidden
              />
              <span className="text-[13px] font-medium text-foreground">
                {step.title}
              </span>
              <span className="text-[12px] leading-relaxed text-muted-foreground">
                {step.body}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
