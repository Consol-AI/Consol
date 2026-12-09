import Link from "next/link";
import { LayoutDashboard, Sparkles } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Shown on Home when the project has not finished setup. */
export function WorkspaceSetupCta() {
  return (
    <section
      className="animate-rise-delay rounded-lg border border-border bg-card px-5 py-6"
      data-testid="workspace-setup-cta"
    >
      <div className="flex items-start gap-3">
        <Sparkles
          className="mt-0.5 size-4 shrink-0 text-foreground"
          aria-hidden
        />
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-foreground">
            Set up your project
          </h2>
          <p className="mt-1 text-[12px] text-muted-foreground">
            Describe your goals or pick a template. Consol recommends agents and
            connectors — you confirm before anything is created.
          </p>
          <Link
            href="/app/workspace/setup"
            className={cn(buttonVariants({ size: "sm" }), "mt-4")}
          >
            <LayoutDashboard className="size-3.5" aria-hidden />
            Start project setup
          </Link>
        </div>
      </div>
    </section>
  );
}
