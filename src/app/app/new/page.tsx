import { CreatePalette } from "@/components/create/create-palette";
import { HomeQuickStart } from "@/components/home/home-quick-start";
import { requirePageViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { resolveActiveWorkspace } from "@/lib/workspace";

/**
 * ClickUp-style "New" surface: create shelf + Forge launcher for the
 * active Space.
 */
export default async function NewPage() {
  const viewer = await requirePageViewer();
  const org = await ensureWorkspace(viewer);
  const active = await resolveActiveWorkspace({
    organizationId: org.id,
    actorSub: viewer.sub,
  });

  return (
    <div className="mx-auto flex w-full max-w-[980px] flex-col gap-6 px-5 py-6 md:px-8 md:py-8">
      <header className="min-w-0">
        <p className="text-[11px] font-medium text-[var(--console-faint)]">
          {active.name ? `${active.name} · ${org.name}` : org.name}
        </p>
        <h1 className="mt-0.5 text-[22px] font-semibold tracking-tight text-foreground">
          New
        </h1>
        <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">
          Start work inside the active Space — jobs, sessions, notes, agents —
          or organize a new Space for a separate product line.
        </p>
      </header>

      <CreatePalette />

      <section className="rounded-2xl border border-border bg-card px-5 py-5">
        <h2 className="text-[14px] font-semibold text-foreground">
          Ask Forge
        </h2>
        <p className="mt-1 text-[12px] text-muted-foreground">
          Describe what you need in plain words. Forge opens a session in this
          Space and proposes the next steps.
        </p>
        <div className="mt-4">
          <HomeQuickStart />
        </div>
      </section>
    </div>
  );
}
