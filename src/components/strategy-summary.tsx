import type { StrategyView } from "@/lib/flows/strategy";
import { stageMeta } from "@/lib/issues/stage-meta";
import { cn } from "@/lib/utils";

const CHANGE_LABEL = {
  added: "New",
  changed: "Tailored",
  same: "",
} as const;

/** Derived strategy: rationale, steps in run order and the diff vs base. */
export function StrategySummary({
  strategy,
  className,
}: {
  strategy: StrategyView;
  className?: string;
}) {
  if (strategy.status === "fallback") {
    return (
      <div
        className={cn(
          "rounded-lg bg-[var(--console-panel)] p-4 text-[13px] text-[var(--console-muted)] ring-1 ring-[var(--console-line)]",
          className,
        )}
      >
        {strategy.fallbackReason ?? "The standard steps will be used."}
      </div>
    );
  }
  return (
    <div
      className={cn(
        "space-y-3 rounded-lg bg-[var(--console-panel)] p-4 ring-1 ring-[var(--console-line)]",
        className,
      )}
    >
      {strategy.reviewRequired && strategy.status === "proposed" ? (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
          This strategy changes the steps of {strategy.baseFlowName}. Review it
          before starting.
        </p>
      ) : null}
      {strategy.rationale ? (
        <p className="text-[13px] leading-relaxed text-[var(--console-ink)]">
          {strategy.rationale}
        </p>
      ) : null}
      <ol className="space-y-1.5">
        {strategy.steps.map((step, index) => {
          const meta = stageMeta(step.type);
          return (
            <li key={step.id} className="flex items-center gap-2 text-[13px]">
              <span className="w-5 text-right text-[11px] text-[var(--console-faint)]">
                {index + 1}.
              </span>
              <span className="text-[var(--console-ink)]">{step.name}</span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[10px] font-medium",
                  meta.badgeClass,
                )}
              >
                {meta.label}
              </span>
              {step.change !== "same" ? (
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[10px] font-medium",
                    step.change === "added"
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-[var(--console-accent-soft)] text-[var(--console-accent)]",
                  )}
                >
                  {CHANGE_LABEL[step.change]}
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>
      {strategy.removed.length ? (
        <p className="text-[12px] text-[var(--console-muted)]">
          Dropped from the standard flow:{" "}
          {strategy.removed.map((step) => step.name).join(", ")}
        </p>
      ) : null}
      {strategy.issues.length ? (
        <ul className="list-disc space-y-0.5 pl-5 text-[12px] text-amber-800">
          {strategy.issues.map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
