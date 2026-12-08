import { cn } from "@/lib/utils";

export function TargetProgressBar({
  ratio,
  achieved,
  className,
}: {
  ratio: number | null;
  achieved: boolean;
  className?: string;
}) {
  const pct =
    ratio == null ? null : Math.max(0, Math.min(100, Math.round(ratio * 100)));
  return (
    <div className={cn("space-y-1", className)}>
      <div className="h-2 overflow-hidden rounded-full bg-[var(--console-line)]">
        <div
          className={cn(
            "h-full rounded-full transition-[width]",
            achieved
              ? "bg-emerald-600"
              : "bg-[var(--console-accent)]",
          )}
          style={{ width: `${pct ?? (achieved ? 100 : 0)}%` }}
          role="progressbar"
          aria-valuenow={pct ?? undefined}
          aria-valuemin={0}
          aria-valuemax={100}
        />
      </div>
      <p className="text-[11px] text-[var(--console-faint)]">
        {achieved
          ? "Threshold met"
          : pct == null
            ? "Progress pending Fact value"
            : `${pct}% of target`}
      </p>
    </div>
  );
}
