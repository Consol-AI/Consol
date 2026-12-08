import Link from "next/link";
import { notFound } from "next/navigation";
import { IssueFocus } from "@/components/issue-focus";
import { requirePageViewer } from "@/lib/auth";
import {
  assertProcessAccess,
  getWorkItem,
  listMessages,
  listStageRunEvents,
  listStageTransitions,
  listStages,
} from "@/lib/factory";
import { StrategySummary } from "@/components/strategy-summary";
import { resolveFlowForOrg } from "@/lib/flows/custom";
import { getStrategyForWorkItem, strategyView } from "@/lib/flows/strategy";
import { getTrigger } from "@/lib/flows/triggers";
import { listWorkItemExternalLinks } from "@/lib/integrations";
import { listAgentRunsForWorkItem } from "@/lib/integrations/agent-runs";
import { workActivity, workItemJobState } from "@/lib/jobs/queue";
import {
  getActiveModelRef,
  listConfiguredModelOptions,
} from "@/lib/models";

/** `work_items.origin` is JSONB; tolerate strings and non-string values. */
function parseOrigin(raw: unknown): Record<string, string> | null {
  const value = typeof raw === "string" ? safeJson(raw) : raw;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export default async function WorkItemPage({
  params,
}: {
  params: Promise<{ itemId: string }>;
}) {
  const { itemId } = await params;
  const viewer = await requirePageViewer();

  const item = await getWorkItem(itemId);
  if (!item) notFound();

  const process = await assertProcessAccess(item.process_id, viewer.sub);
  if (!process) notFound();

  const [
    stages,
    transitions,
    itemMessages,
    runEvents,
    externalLinks,
    agentRuns,
    activity,
    jobState,
  ] = await Promise.all([
    listStages(process.id),
    listStageTransitions(process.id),
    listMessages({ workItemId: item.id }),
    listStageRunEvents(item.id),
    listWorkItemExternalLinks(item.id),
    listAgentRunsForWorkItem(item.id),
    workActivity({ workItemId: item.id }),
    workItemJobState(item.id),
  ]);

  const flowBacked =
    transitions.length > 0 &&
    stages.some((s) => s.stage_type && s.stage_type !== "legacy");
  const flow = await resolveFlowForOrg(
    process.template_key,
    process.organization_id,
  );
  const strategy = await getStrategyForWorkItem(process.organization_id, item.id);
  const origin = parseOrigin(item.origin);
  const startedBy =
    origin?.source === "trigger" && origin.trigger_id
      ? await getTrigger(process.organization_id, origin.trigger_id)
      : null;
  const triggerName = startedBy?.name ?? origin?.trigger_name ?? null;

  return (
    // At xl the page fits the viewport (like the work list) so only the two
    // columns inside IssueFocus scroll — never the page around them.
    <div className="mx-auto w-full max-w-[1100px] space-y-3 px-5 py-5 md:px-8 md:py-6 xl:flex xl:min-h-0 xl:flex-1 xl:flex-col">
      <div className="animate-rise flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[12px] text-[var(--console-faint)]">
        <Link
          href="/app/work"
          className="transition hover:text-[var(--console-accent)]"
        >
          Work
        </Link>
        <span aria-hidden>/</span>
        <span className="text-[var(--console-muted)]">{process.name}</span>
        {origin?.source === "trigger" ? (
          <span className="text-[var(--console-faint)]" title={origin.trigger_id}>
            · via {origin.kind === "schedule" ? "schedule" : "API"}
            {triggerName ? ` “${triggerName}”` : ""}
          </span>
        ) : null}
      </div>
      {strategy ? (
        <details className="animate-rise group">
          <summary className="cursor-pointer list-none text-[12px] text-[var(--console-faint)] transition hover:text-[var(--console-muted)] [&::-webkit-details-marker]:hidden">
            <span className="inline-flex items-center gap-1 text-[var(--console-muted)] group-open:text-[var(--console-ink)]">
              {strategy.status === "fallback"
                ? "Strategy · standard steps"
                : "Strategy"}
              <span
                className="text-[10px] text-[var(--console-faint)] transition group-open:rotate-90"
                aria-hidden
              >
                ›
              </span>
            </span>
          </summary>
          <StrategySummary strategy={strategyView(strategy)} className="mt-2" />
        </details>
      ) : null}
      <IssueFocus
        processId={process.id}
        item={item}
        stages={stages}
        transitions={transitions}
        flowBacked={flowBacked}
        runEvents={runEvents}
        messages={itemMessages}
        externalLinks={externalLinks}
        agentRuns={agentRuns}
        activity={activity}
        jobState={jobState}
        flowInputs={flow?.inputs ?? []}
        modelOptions={listConfiguredModelOptions()}
        defaultModelRef={getActiveModelRef()}
      />
    </div>
  );
}
