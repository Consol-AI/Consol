export function SidebarSkeleton() {
  return (
    <aside
      className="console-sidebar hidden shrink-0 md:flex"
      aria-hidden
    >
      <div className="flex w-[52px] flex-col items-center gap-2 border-r border-border bg-[#2a2e37] py-3">
        <div className="mb-1 size-9 animate-pulse rounded-lg bg-white/10" />
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className="size-9 animate-pulse rounded-lg bg-white/10"
          />
        ))}
      </div>
      <div className="flex w-[248px] flex-col bg-sidebar">
        <div className="space-y-1.5 px-4 pb-2 pt-3.5">
          <div className="h-3.5 w-28 animate-pulse rounded bg-muted" />
          <div className="h-2.5 w-36 animate-pulse rounded bg-muted/70" />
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
              key={`space-${i}`}
              className="h-7 animate-pulse rounded-md bg-muted/70"
            />
          ))}
        </nav>
      </div>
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
