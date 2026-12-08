import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { TargetEditor } from "@/components/targets/target-editor";
import { requirePageViewer } from "@/lib/auth";
import { assertOrgAccess, ensureWorkspace } from "@/lib/factory";
import { listMetrics } from "@/lib/facts";

export default async function NewTargetPage() {
  const viewer = await requirePageViewer();
  const org = await ensureWorkspace(viewer);
  if (!(await assertOrgAccess(org.id, viewer.sub))) return null;

  const metrics = await listMetrics(org.id);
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
        <h1 className="mt-2 text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
          New target
        </h1>
        <p className="mt-1 text-[13px] text-[var(--console-muted)]">
          Pick a Fact and a threshold. After you create it, AI can propose
          objectives that continuously move you toward the number.
        </p>
      </div>
      <div className="rounded-xl bg-[var(--console-surface)] px-5 py-5 ring-1 ring-[var(--console-line)]">
        <TargetEditor facts={facts} />
      </div>
      {facts.length === 0 ? (
        <p className="text-[13px] text-[var(--console-muted)]">
          Need a Fact first?{" "}
          <Link href="/app/facts/new" className="underline">
            Create one
          </Link>
          .
        </p>
      ) : null}
    </div>
  );
}
