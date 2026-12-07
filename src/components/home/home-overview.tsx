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
      <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-6 px-5 py-6 md:px-8 md:py-8">
        <header className="animate-rise flex flex-col gap-4">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[12px] text-[var(--console-faint)]">
                {workspaceName ? `${workspaceName} · ${orgName}` : orgName}
              </p>
              <h1 className="mt-0.5 text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
                Home
              </h1>
              <p
                className="mt-1 text-[13px] text-[var(--console-muted)]"
                data-testid="home-status"
              >
                {statusLine(counts)}
              </p>
            </div>
            <div className="flex shrink-0 gap-2">
              {workspaceReady ? (
                <Link
                  href="/app/workspace"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-white px-3 text-[12px] text-[var(--console-ink)] ring-1 ring-[var(--console-line)] hover:bg-[var(--console-hover)]"
                >
                  Workspace
                </Link>
              ) : (
                <Link
                  href="/app/workspace/setup"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-white px-3 text-[12px] text-[var(--console-ink)] ring-1 ring-[var(--console-line)] hover:bg-[var(--console-hover)]"
                >
                  Set up workspace
                </Link>
              )}
              <Link
                href="/app/sessions/new"
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-white px-3 text-[12px] text-[var(--console-ink)] ring-1 ring-[var(--console-line)] hover:bg-[var(--console-hover)]"
              >
                <MessageSquareText className="size-3.5" aria-hidden />
                New session
              </Link>
              <Link
                href="/app/work/new"
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--console-ink)] px-3 text-[12px] text-white hover:bg-[var(--console-accent)]"
              >
                <Plus className="size-3.5" aria-hidden />
                Start flow
              </Link>
            </div>
          </div>
          <HomeQuickStart />
        </header>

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
        "overflow-hidden rounded-xl bg-[var(--console-surface)] shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]",
        className,
      )}
    >
      <header className="flex items-center justify-between gap-3 border-b border-[var(--console-line)] px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-[13px] font-semibold text-[var(--console-ink)]">
            {title}
          </h2>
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
      className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-[var(--console-accent)] hover:text-[var(--console-accent-hover)]"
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
      <div className="flex items-center justify-between gap-3 bg-[var(--console-panel)]/60 px-4 py-1.5">
        <p
          className={cn(
            "text-[10px] font-semibold uppercase tracking-[0.06em]",
            tone === "amber" && "text-amber-700",
            tone === "red" && "text-red-700",
            tone === "accent" && "text-[var(--console-accent)]",
          )}
        >
          {label} · {total}
        </p>
        {total > shown ? (
          <ViewAll href={href} label={`View all ${total}`} />
        ) : null}
      </div>
      <ul className="divide-y divide-[var(--console-line)]">{children}</ul>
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
        className="flex items-start gap-3 px-4 py-3 transition hover:bg-[var(--console-hover)]"
      >
        <span className="mt-0.5 shrink-0">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-[var(--console-ink)]">
            {title}
          </span>
          <span className="mt-0.5 block truncate text-[11px] text-[var(--console-muted)]">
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
        <div className="flex items-center gap-2 px-4 py-6 text-[12px] text-[var(--console-muted)]">
          <CheckCircle2 className="size-4 text-emerald-600" aria-hidden />
          You&apos;re all caught up.
        </div>
      ) : (
        <div className="divide-y divide-[var(--console-line)]">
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
              label="Waiting on a decision"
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
  return (
    <Row
      href={workItemHref(item)}
      icon={<ShieldCheck className="size-4 text-amber-600" aria-hidden />}
      title={item.title}
      meta={`${item.process_name} · ${item.stage_name}`}
      aside={`waiting ${ago(item.updated_at)}`}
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
            className="size-4 text-[var(--console-accent)]"
            aria-hidden
          />
        ) : (
          <BookOpen
            className="size-4 text-[var(--console-accent)]"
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
        <p className="px-4 py-6 text-[12px] text-[var(--console-muted)]">
          Agent stages and coding-agent runs show up here while they work.
        </p>
      ) : (
        <ul className="divide-y divide-[var(--console-line)]">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex items-start gap-3 px-4 py-3 transition hover:bg-[var(--console-hover)]"
            >
              <span className="mt-1 shrink-0 text-[var(--console-accent)]">
                <LiveDot />
              </span>
              <Link href={workItemHref(item)} className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-[var(--console-ink)]">
                  {item.title}
                </span>
                <span className="mt-0.5 block truncate text-[11px] text-[var(--console-muted)]">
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
                    className="inline-flex items-center gap-0.5 font-medium text-[var(--console-accent)] hover:text-[var(--console-accent-hover)]"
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
      title="Recent sessions"
      action={<ViewAll href="/app/sessions" label="All sessions" />}
    >
      {sessions.length === 0 ? (
        <p className="px-4 py-6 text-[12px] text-[var(--console-muted)]">
          No sessions yet. Ask Forge above to start one.
        </p>
      ) : (
        <ul className="divide-y divide-[var(--console-line)]">
          {sessions.map((session) => (
            <li key={session.id}>
              <Link
                href={`/app/sessions/${session.id}`}
                className="flex items-center gap-2 px-4 py-2.5 transition hover:bg-[var(--console-hover)]"
              >
                <MessageSquareText
                  className="size-3.5 shrink-0 text-[var(--console-faint)]"
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate text-[12px] text-[var(--console-ink)]">
                  {session.title}
                </span>
                {session.open_proposals > 0 ? (
                  <Badge className="h-5 shrink-0 border-transparent bg-[var(--console-accent-soft)] px-1.5 text-[10px] text-[var(--console-accent)]">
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
        <p className="px-4 py-6 text-[12px] text-[var(--console-muted)]">
          Stage results and agent runs appear here as flows progress.
        </p>
      ) : (
        <ol className="divide-y divide-[var(--console-line)]">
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
                  className="flex items-start gap-2.5 px-4 py-2.5 transition hover:bg-[var(--console-hover)]"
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
                    <span className="block truncate text-[12px] text-[var(--console-ink)]">
                      <span className="font-medium">{entry.label}</span>{" "}
                      {verb}
                    </span>
                    <span className="block truncate text-[11px] text-[var(--console-muted)]">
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
          title: "Open your workspace hub",
          body: "Objectives, active packs, and shortcuts to teammates, flows, and Facts.",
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
          body: "Link GitHub, coding agents, and email so packs can do real work.",
        },
      ]
    : [
        {
          href: "/app/workspace/setup",
          icon: Workflow,
          title: "Set up your workspace",
          body: "Template or description → review packs and objectives → confirm.",
        },
        {
          href: "/app/sessions/new",
          icon: MessageSquareText,
          title: "Start a session with Forge",
          body: "Describe a goal in plain words; Forge proposes the work for you to confirm.",
        },
        {
          href: "/app/connectors",
          icon: Plug,
          title: "Connect your tools",
          body: "Link GitHub, coding agents, and email so packs can do real work.",
        },
      ];
  return (
    <section
      className="animate-rise-delay rounded-xl bg-[var(--console-surface)] px-5 py-6 shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]"
      data-testid="home-onboarding"
    >
      <h2 className="text-[15px] font-semibold text-[var(--console-ink)]">
        Welcome to your factory
      </h2>
      <p className="mt-1 text-[12px] text-[var(--console-muted)]">
        {workspaceReady
          ? "You do not need to know SEO, engineering, or analytics up front. Start from an outcome or the workspace hub."
          : "First set up your workspace so Consol can pair the right packs and playbooks — then run the business from Home."}
      </p>
      <ul className="mt-4 grid gap-3 md:grid-cols-3">
        {steps.map((step) => (
          <li key={step.href}>
            <Link
              href={step.href}
              className="flex h-full flex-col gap-1.5 rounded-lg bg-white px-4 py-3.5 ring-1 ring-[var(--console-line)] transition hover:ring-[var(--console-accent)]"
            >
              <step.icon
                className="size-4 text-[var(--console-accent)]"
                aria-hidden
              />
              <span className="text-[13px] font-medium text-[var(--console-ink)]">
                {step.title}
              </span>
              <span className="text-[12px] leading-relaxed text-[var(--console-muted)]">
                {step.body}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
