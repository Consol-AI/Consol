export function SidebarSkeleton() {
  return (
    <aside
      className="console-sidebar hidden w-[248px] shrink-0 flex-col bg-sidebar md:flex"
      aria-hidden
    >
      <div className="flex flex-col gap-3 px-3 pb-3 pt-3.5">
        <div className="flex items-center gap-2 px-1">
          <div className="size-7 animate-pulse rounded-md bg-muted" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="h-3 w-16 animate-pulse rounded bg-muted" />
            <div className="h-2.5 w-24 animate-pulse rounded bg-muted/70" />
          </div>
          <div className="size-7 animate-pulse rounded-md bg-muted" />
        </div>
        <div className="h-11 animate-pulse rounded-md border border-border bg-card" />
      </div>
      <div className="mx-3 h-px bg-border" />
      <nav className="flex flex-1 flex-col gap-1.5 px-2.5 pt-3">
        <div className="mb-1 h-2.5 w-10 animate-pulse rounded bg-muted px-2" />
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className="h-8 animate-pulse rounded-md bg-muted/80"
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
