export function SidebarSkeleton() {
  return (
    <aside
      className="console-sidebar hidden w-[280px] shrink-0 flex-col bg-sidebar md:flex"
      aria-hidden
    >
      <div className="flex items-center gap-2.5 px-4 pb-2 pt-4">
        <div className="size-8 animate-pulse rounded-lg bg-muted" />
        <div className="space-y-1.5">
          <div className="h-3.5 w-28 animate-pulse rounded bg-muted" />
          <div className="h-2.5 w-36 animate-pulse rounded bg-muted/70" />
        </div>
      </div>
      <nav className="flex flex-1 flex-col gap-1.5 px-2.5 pt-2">
        {Array.from({ length: 3 }).map((_, i) => (
          <div
            key={`home-${i}`}
            className="h-8 animate-pulse rounded-md bg-muted/80"
          />
        ))}
        <div className="my-2 h-px bg-border" />
        <div className="mb-1 h-2.5 w-14 animate-pulse rounded bg-muted" />
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={`project-${i}`}
            className="h-7 animate-pulse rounded-md bg-muted/70"
          />
        ))}
      </nav>
    </aside>
  );
}

export function MobileBarSkeleton() {
  return (
    <div
      className="flex items-center justify-between border-b border-border bg-sidebar px-4 py-3 md:hidden"
      aria-hidden
    >
      <div className="flex items-center gap-2.5">
        <div className="size-7 animate-pulse rounded-md bg-muted" />
        <div className="space-y-1.5">
          <div className="h-3 w-14 animate-pulse rounded bg-muted" />
          <div className="h-2.5 w-20 animate-pulse rounded bg-muted/70" />
        </div>
      </div>
    </div>
  );
}
