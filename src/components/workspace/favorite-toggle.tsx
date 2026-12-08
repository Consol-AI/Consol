"use client";

import { Star } from "lucide-react";
import { useSpaceFavorites } from "@/lib/workspace/favorites";
import type { SpaceLeafId } from "@/lib/workspace/space-nav";
import { cn } from "@/lib/utils";

export function FavoriteToggle({
  leafId,
  className,
}: {
  leafId: SpaceLeafId;
  className?: string;
}) {
  const [, { toggle, isFavorite }] = useSpaceFavorites();
  const active = isFavorite(leafId);

  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={active ? "Remove from favorites" : "Add to favorites"}
      title={active ? "Remove from favorites" : "Add to favorites"}
      onClick={() => toggle(leafId)}
      className={cn(
        "grid size-7 place-items-center rounded-md transition-colors",
        active
          ? "text-amber-500 hover:bg-amber-500/10"
          : "text-[var(--console-faint)] hover:bg-muted hover:text-foreground",
        className,
      )}
    >
      <Star
        className={cn("size-3.5", active && "fill-current")}
        aria-hidden
      />
    </button>
  );
}
