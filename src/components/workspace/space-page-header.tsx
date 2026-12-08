import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { FavoriteToggle } from "@/components/workspace/favorite-toggle";
import type { SpaceLeafId } from "@/lib/workspace/space-nav";
import { cn } from "@/lib/utils";

export type SpaceCrumb = {
  label: string;
  href?: string;
};

/**
 * ClickUp-style page chrome for surfaces nested under a Space:
 * Space › Folder › List + title row + optional favorite star.
 */
export function SpacePageHeader({
  spaceName,
  crumbs,
  title,
  description,
  actions,
  favoriteId,
  className,
}: {
  spaceName: string;
  crumbs: SpaceCrumb[];
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** When set, shows a star to pin this list into Favorites. */
  favoriteId?: SpaceLeafId;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "sticky top-0 z-10 border-b border-border bg-background/90 px-5 py-3 backdrop-blur-md md:px-7",
        className,
      )}
    >
      <nav
        aria-label="Space location"
        className="mb-1.5 flex flex-wrap items-center gap-1 text-[11px] text-[var(--console-faint)]"
      >
        <Link
          href="/app/workspace"
          prefetch
          className="truncate font-medium hover:text-foreground"
        >
          {spaceName}
        </Link>
        {crumbs.map((crumb) => (
          <span key={`${crumb.label}-${crumb.href ?? ""}`} className="contents">
            <ChevronRight className="size-3 shrink-0 opacity-60" aria-hidden />
            {crumb.href ? (
              <Link
                href={crumb.href}
                prefetch
                className="truncate hover:text-foreground"
              >
                {crumb.label}
              </Link>
            ) : (
              <span className="truncate text-muted-foreground">{crumb.label}</span>
            )}
          </span>
        ))}
      </nav>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[18px] font-semibold tracking-tight text-foreground">
              {title}
            </h1>
            {favoriteId ? <FavoriteToggle leafId={favoriteId} /> : null}
          </div>
          {description ? (
            <p className="mt-0.5 max-w-2xl text-[12px] text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
        {actions ? (
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {actions}
          </div>
        ) : null}
      </div>
    </header>
  );
}
