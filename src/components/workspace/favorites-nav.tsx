"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  Briefcase,
  Crosshair,
  Database,
  GitBranch,
  LayoutDashboard,
  Star,
  Users,
} from "lucide-react";
import { NavPending } from "@/components/nav-pending";
import { useSpaceFavorites } from "@/lib/workspace/favorites";
import {
  getSpaceLeaf,
  leafActive,
  type SpaceLeafId,
} from "@/lib/workspace/space-nav";
import { cn } from "@/lib/utils";

const ICONS = {
  overview: LayoutDashboard,
  work: Briefcase,
  flows: GitBranch,
  targets: Crosshair,
  facts: Database,
  knowledge: BookOpen,
  teammates: Users,
} as const satisfies Record<SpaceLeafId, typeof Briefcase>;

/** ClickUp-style Favorites strip for the secondary sidebar. */
export function FavoritesNav() {
  const pathname = usePathname();
  const [favorites] = useSpaceFavorites();

  if (favorites.length === 0) {
    return (
      <div className="px-2" data-testid="favorites-empty">
        <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--console-faint)]">
          Favorites
        </p>
        <p className="rounded-md px-2 py-1.5 text-[11px] leading-snug text-[var(--console-faint)]">
          Star a Space list (Work, Targets, …) to pin it here.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-0.5" data-testid="favorites-nav">
      <p className="mb-0.5 px-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--console-faint)]">
        Favorites
      </p>
      {favorites.map((id) => {
        const leaf = getSpaceLeaf(id);
        const Icon = ICONS[id];
        const active = leafActive(pathname, leaf);
        return (
          <Link
            key={id}
            href={leaf.href}
            prefetch
            className={cn(
              "flex items-center gap-2 rounded-md px-2 py-[6px] text-[12.5px] transition-colors",
              active
                ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Star
              className={cn(
                "size-3 shrink-0",
                active ? "fill-amber-500 text-amber-500" : "text-amber-500/80",
              )}
              aria-hidden
            />
            <Icon
              className={cn(
                "size-3.5 shrink-0",
                active ? "text-primary" : "opacity-70",
              )}
              aria-hidden
            />
            <span className="min-w-0 flex-1 truncate">{leaf.label}</span>
            <NavPending />
          </Link>
        );
      })}
    </div>
  );
}
