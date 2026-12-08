import Link from "next/link";
import { MessagesSquare, Plus } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { SignOutButton } from "@/components/sign-out-button";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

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
    <div className="flex items-center justify-between border-b border-border bg-sidebar px-4 py-3 md:hidden">
      <div className="flex items-center gap-2.5">
        <BrandMark className="size-7" />
        <div>
          <Link
            href="/app"
            prefetch
            className="text-[13px] font-semibold tracking-tight text-foreground"
          >
            Consol
          </Link>
          <p
            className="truncate text-[11px] text-muted-foreground"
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
          className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
        >
          <MessagesSquare className="size-3.5" aria-hidden />
          Sessions
        </Link>
        <Link
          href="/app/sessions/new"
          prefetch
          aria-label="New session"
          className={cn(buttonVariants({ size: "icon-sm" }))}
        >
          <Plus className="size-3.5" aria-hidden />
        </Link>
        <p className="hidden truncate text-[12px] text-muted-foreground sm:block">
          {viewerName}
        </p>
        {canSignOut ? <SignOutButton /> : null}
      </div>
    </div>
  );
}
