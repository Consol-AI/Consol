import Link from "next/link";
import { notFound } from "next/navigation";
import { IssueFocus } from "@/components/issue-focus";
import { getViewer } from "@/lib/auth";
import {
  assertProcessAccess,
  getWorkItem,
  listMessages,
  listStageRunEvents,
  listStageTransitions,
  listStages,
} from "@/lib/factory";
import { resolveFlowForOrg } from "@/lib/flows/custom";
import { listWorkItemExternalLinks } from "@/lib/integrations";
import { listAgentRunsForWorkItem } from "@/lib/integrations/agent-runs";
import { workActivity, workItemJobState } from "@/lib/jobs/queue";
import {
  getActiveModelRef,
  listConfiguredModelOptions,
} from "@/lib/models";

export default async function WorkItemPage({
  params,
}: {
  params: Promise<{ itemId: string }>;
}) {
  const { itemId } = await params;
  const viewer = await getViewer();
  if (!viewer) notFound();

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

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-5 px-5 py-6 md:px-8 md:py-8">
      <div className="animate-rise text-[12px] text-[var(--console-faint)]">
        <Link
          href="/app/work"
          className="transition hover:text-[var(--console-accent)]"
        >
          Work
        </Link>
        <span className="mx-1.5">/</span>
        <span className="text-[var(--console-muted)]">{process.name}</span>
      </div>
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
