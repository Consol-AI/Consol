import type { SemanticMetric } from "@/lib/facts/types";
import { typedValueText } from "@/lib/facts/value-types";
import type {
  TargetComparator,
  TargetProgress,
  WorkspaceTarget,
} from "@/lib/targets/types";

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && !Number.isNaN(Number(value))) {
    return Number(value);
  }
  return null;
}

export function isTargetAchieved(
  comparator: TargetComparator,
  current: unknown,
  target: unknown,
): boolean {
  const a = asNumber(current);
  const b = asNumber(target);
  if (a !== null && b !== null) {
    if (comparator === "gte") return a >= b;
    if (comparator === "lte") return a <= b;
    return a === b;
  }
  if (comparator === "eq") {
    return JSON.stringify(current) === JSON.stringify(target);
  }
  return false;
}

/** Progress ratio for display (null when not meaningful). */
export function progressRatio(
  comparator: TargetComparator,
  current: unknown,
  target: unknown,
): number | null {
  const a = asNumber(current);
  const b = asNumber(target);
  if (a === null || b === null || b === 0) return null;
  if (comparator === "gte") {
    if (b < 0) return null;
    return Math.max(0, Math.min(1, a / b));
  }
  if (comparator === "lte") {
    // Closer to (or under) the ceiling = better. Cap at 1 when already under.
    if (a <= b) return 1;
    if (a === 0) return null;
    return Math.max(0, Math.min(1, b / a));
  }
  return a === b ? 1 : 0;
}

function comparatorLabel(comparator: TargetComparator): string {
  if (comparator === "gte") return "≥";
  if (comparator === "lte") return "≤";
  return "=";
}

export function computeTargetProgress(
  target: WorkspaceTarget,
  metric: SemanticMetric | null,
): TargetProgress {
  const currentValue = metric?.value ?? null;
  const currentValueText =
    metric?.valueText ??
    (metric
      ? typedValueText(
          metric.valueType,
          metric.value,
          metric.unit,
          metric.valueOptions,
        )
      : null);
  const metricName = metric?.name ?? (target.metricKey || null);
  const metricUnit = metric?.unit ?? "";
  const achieved = isTargetAchieved(
    target.comparator,
    currentValue,
    target.targetValue,
  );
  const ratio = progressRatio(
    target.comparator,
    currentValue,
    target.targetValue,
  );

  const currentLabel =
    currentValueText ||
    (currentValue == null ? "—" : String(currentValue));
  // targetValueText / valueText from Facts already include the unit when set.
  const goalLabel =
    target.targetValueText ||
    (target.targetValue == null
      ? "?"
      : metric
        ? typedValueText(
            metric.valueType,
            target.targetValue,
            metric.unit,
            metric.valueOptions,
          ) || String(target.targetValue)
        : String(target.targetValue));
  const summary = `${currentLabel} → ${comparatorLabel(target.comparator)} ${goalLabel}`;

  return {
    currentValue,
    currentValueText,
    metricName,
    metricUnit,
    ratio,
    achieved,
    summary,
  };
}
