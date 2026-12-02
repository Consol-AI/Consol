"use client";

import { memo, useContext } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { AlertTriangle, CalendarClock, Hand, Webhook, type LucideIcon } from "lucide-react";
import { FlowCanvasContext } from "@/components/flow-editor/flow-node";
import {
  TRIGGER_OUTPUT_PORT,
  type TriggerCanvasNode,
  type TriggerNodeData,
} from "@/components/flow-editor/rf-mapping";
import { formatRelativeTime } from "@/lib/issues/stage-meta";
import { cn } from "@/lib/utils";

export const TRIGGER_ICONS: Record<TriggerNodeData["kind"], LucideIcon> = {
  manual: Hand,
  api: Webhook,
  schedule: CalendarClock,
};

export const TRIGGER_KIND_LABELS: Record<TriggerNodeData["kind"], string> = {
  manual: "Manual",
  api: "API",
  schedule: "Schedule",
};

function StatusBadge({ data }: { data: TriggerNodeData }) {
  if (!data.flowActive) {
    return (
      <span
        className="rounded px-1 py-px text-[9px] font-medium bg-amber-50 text-amber-800"
        title="Triggers record a skipped event until the flow is saved & activated"
      >
        paused (flow inactive)
      </span>
    );
  }
  if (data.kind === "manual" || data.enabled) {
    return (
      <span className="rounded px-1 py-px text-[9px] font-medium bg-emerald-50 text-emerald-700">
        on
      </span>
    );
  }
  return (
    <span className="rounded px-1 py-px text-[9px] font-medium bg-[var(--console-panel)] text-[var(--console-muted)]">
      off
    </span>
  );
}

function Detail({ data }: { data: TriggerNodeData }) {
  if (data.kind === "manual") {
    return <>Started by hand from Work</>;
  }
  const fired = (
    <>
      last fired{" "}
      {data.lastFiredAt ? (
        <time dateTime={data.lastFiredAt} suppressHydrationWarning>
          {formatRelativeTime(data.lastFiredAt)}
        </time>
      ) : (
        "never"
      )}
    </>
  );
  if (data.kind === "schedule") {
    return (
      <>
        {data.schedule ? <code className="font-mono">{data.schedule}</code> : null}
        <br />
        next run{" "}
        {data.enabled && data.flowActive && data.nextRunAt ? (
          <time dateTime={data.nextRunAt} suppressHydrationWarning>
            {new Date(data.nextRunAt).toLocaleString()}
          </time>
        ) : (
          "paused"
        )}
        {" · "}
        {fired}
      </>
    );
  }
  return fired;
}

/**
 * A way the flow starts. Generated from the flow's triggers, not stored in the
 * graph; its single output always points at the first step.
 */
export const TriggerNode = memo(function TriggerNode({
  data,
  selected,
}: NodeProps<TriggerCanvasNode>) {
  const { inputIssues = [], entryId } = useContext(FlowCanvasContext);
  const Icon = TRIGGER_ICONS[data.kind];
  const issues = data.kind === "manual" ? inputIssues : [];
  const errors = issues.filter((issue) => issue.severity === "error");
  return (
    <div
      className={cn(
        "relative w-[210px] rounded-xl bg-[var(--console-surface)] text-left shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)] transition",
        selected && "ring-2 ring-[var(--console-accent)]",
        errors.length > 0 && !selected && "ring-2 ring-red-400",
        (!data.flowActive || (data.kind !== "manual" && !data.enabled)) && "opacity-75",
      )}
    >
      <div className="absolute inset-y-3 left-0 w-0.5 rounded-full bg-emerald-500" />
      <div className="px-3 py-2.5 pl-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-[10px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
            <Icon className="size-3" aria-hidden />
            Trigger · {TRIGGER_KIND_LABELS[data.kind]}
          </span>
          {errors.length > 0 ? (
            <span
              className="inline-flex items-center gap-0.5 text-[10px] font-medium text-red-600"
              title={errors.map((issue) => issue.message).join("\n")}
            >
              <AlertTriangle className="size-3" aria-hidden />
              {errors.length}
            </span>
          ) : data.lastError ? (
            <span
              className="inline-flex items-center text-amber-600"
              title={`Last attempt: ${data.lastError}`}
              aria-label="Last attempt failed"
            >
              <AlertTriangle className="size-3" aria-hidden />
            </span>
          ) : null}
        </div>
        <div className="mt-1 flex items-center justify-between gap-2">
          <p className="min-w-0 truncate text-[13px] font-semibold tracking-tight text-[var(--console-ink)]">
            {data.name}
          </p>
          <StatusBadge data={data} />
        </div>
        <p className="mt-0.5 text-[10px] leading-snug text-[var(--console-muted)]">
          <Detail data={data} />
        </p>
      </div>
      <div className="relative flex justify-end border-t border-[var(--console-line)] px-3 py-1.5">
        {!entryId ? (
          <span className="mr-auto text-[10px] text-amber-700">Not connected</span>
        ) : null}
        <span className="pr-1 text-[10px] text-[var(--console-muted)]">Starts</span>
        <Handle
          id={TRIGGER_OUTPUT_PORT}
          type="source"
          position={Position.Right}
          className="!-right-[17px] !size-2.5 !border-2 !border-white !bg-emerald-500"
        />
      </div>
    </div>
  );
});
