import { CustomFlowList } from "@/components/custom-flow-list";
import { FlowCatalog } from "@/components/flow-catalog";
import { getViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { listFlows } from "@/lib/flows";
import { listCustomFlows } from "@/lib/flows/custom";

export default async function FlowsPage() {
  const viewer = await getViewer();
  if (!viewer) {
    return (
      <div className="m-6 rounded-xl bg-[var(--console-surface)] p-8 text-center shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)] md:m-10">
        <h1 className="text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
          Sign in required
        </h1>
        <p className="mt-2 text-[13px] text-[var(--console-muted)]">
          Set{" "}
          <code className="rounded bg-[var(--console-panel)] px-1.5 py-0.5 text-[12px]">
            CONSOL_DEMO_AUTH=1
          </code>{" "}
          locally, or publish the app to continue.
        </p>
      </div>
    );
  }

  const org = await ensureWorkspace(viewer);
  const customFlows = await listCustomFlows(org.id);

  return (
    <FlowCatalog flows={listFlows()}>
      <CustomFlowList flows={customFlows} />
    </FlowCatalog>
  );
}
