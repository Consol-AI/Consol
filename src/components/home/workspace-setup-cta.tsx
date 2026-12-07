import Link from "next/link";
import { LayoutDashboard, Sparkles } from "lucide-react";

/** Shown on Home when the workspace has not finished setup. */
export function WorkspaceSetupCta() {
  return (
    <section
      className="animate-rise-delay rounded-xl bg-[var(--console-surface)] px-5 py-6 shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]"
      data-testid="workspace-setup-cta"
    >
      <div className="flex items-start gap-3">
        <Sparkles
          className="mt-0.5 size-4 shrink-0 text-[var(--console-accent)]"
          aria-hidden
        />
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-[var(--console-ink)]">
            Set up your workspace
          </h2>
          <p className="mt-1 text-[12px] text-[var(--console-muted)]">
            Describe your business or pick a template (listing marketplace,
            software product, or blank). Consol proposes capability packs and
            objectives — you confirm before teammates, flows, and playbooks are
            created.
          </p>
          <Link
            href="/app/workspace/setup"
            className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-md bg-[var(--console-ink)] px-3 text-[12px] text-white hover:bg-[var(--console-accent)]"
          >
            <LayoutDashboard className="size-3.5" aria-hidden />
            Start workspace setup
          </Link>
        </div>
      </div>
    </section>
  );
}
