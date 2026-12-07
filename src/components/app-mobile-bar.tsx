import Link from "next/link";
import { MessagesSquare, Plus } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { SignOutButton } from "@/components/sign-out-button";

export function AppMobileBar({
  orgName,
  viewerName,
  canSignOut = false,
  workspaceName,
}: {
  orgName: string;
  viewerName: string;
  canSignOut?: boolean;
  workspaceName?: string;
}) {
  return (
    <div className="flex items-center justify-between bg-[var(--console-sidebar)] px-4 py-3 ring-1 ring-[var(--console-line)] md:hidden">
      <div className="flex items-center gap-2.5">
        <BrandMark className="size-7" />
        <div>
          <Link
            href="/app"
            prefetch
            className="text-[13px] font-semibold text-[var(--console-ink)]"
          >
            Consol
          </Link>
          <p
            className="truncate text-[11px] text-[var(--console-faint)]"
            data-testid="mobile-workspace-name"
          >
            {workspaceName ? `${workspaceName} · ${orgName}` : orgName}
          </p>
        </div>
      </div>
      <div className="flex min-w-0 items-center gap-1.5">
        <Link
          href="/app/sessions"
          prefetch
          className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12px] text-[var(--console-muted)] ring-1 ring-[var(--console-line)] hover:text-[var(--console-ink)]"
        >
          <MessagesSquare className="size-3.5" aria-hidden />
          Sessions
        </Link>
        <Link
          href="/app/sessions/new"
          prefetch
          aria-label="New session"
          className="inline-flex size-7 items-center justify-center rounded-md bg-[var(--console-ink)] text-white hover:bg-[var(--console-accent)]"
        >
          <Plus className="size-3.5" aria-hidden />
        </Link>
        <p className="hidden truncate text-[12px] text-[var(--console-muted)] sm:block">
          {viewerName}
        </p>
        {canSignOut ? <SignOutButton /> : null}
      </div>
    </div>
  );
}
