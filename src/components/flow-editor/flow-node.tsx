"use client";

import {
  createContext,
  createElement,
  memo,
  useContext,
  type ComponentType,
} from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  AlertTriangle,
  Bot,
  Flag,
  GitBranch,
  Globe,
  Play,
  ShieldCheck,
  Terminal,
  Users,
  type LucideIcon,
} from "lucide-react";
import { nodeDisplayName, nodeRegistry, WORK_PORT } from "@/lib/flows/graph/registry";
import { AUTO_END_OUTCOMES, type ValidationIssue } from "@/lib/flows/graph/types";
import { cn } from "@/lib/utils";
import type { EditorNode } from "@/components/flow-editor/rf-mapping";

const ICONS: Record<string, LucideIcon> = {
  play: Play,
  bot: Bot,
  "shield-check": ShieldCheck,
  users: Users,
  terminal: Terminal,
  globe: Globe,
  flag: Flag,
};

/** Icon for a registry `icon` key; unknown keys get a generic glyph. */
export function NodeIconGlyph({
  icon,
  className,
}: {
  icon: string;
  className?: string;
}) {
  return createElement(ICONS[icon] ?? GitBranch, { className, "aria-hidden": true });
}

const ACCENTS: Record<string, string> = {
  Flow: "bg-primary",
  Steps: "bg-[var(--console-accent)]",
};

export type NodeHighlight = "added" | "changed" | null;

export type FlowCanvasContextValue = {
  issuesByNode: Map<string, ValidationIssue[]>;
  highlights: Map<string, NodeHighlight>;
  /** The flow's first step, when it can be determined. */
  entryId: string | null;
  /** `${nodeId}:${portId}` for every output with an edge. */
  connectedPorts: Set<string>;
  /** Start form (`inputs.*`) issues, shown on the Manual start node. */
  inputIssues?: ValidationIssue[];
};

export const FlowCanvasContext = createContext<FlowCanvasContextValue>({
  issuesByNode: new Map(),
  highlights: new Map(),
  entryId: null,
  connectedPorts: new Set(),
  inputIssues: [],
});

/**
 * Optional per-type canvas renderers. Types without one use the generic
 * card below, so a new node type shows up without editor changes.
 */
export const NODE_RENDERERS: Record<string, ComponentType<NodeProps<EditorNode>>> = {};

function GenericFlowNode(props: NodeProps<EditorNode>) {
  const { id, data, selected } = props;
  const { issuesByNode, highlights, entryId, connectedPorts } = useContext(FlowCanvasContext);
  const isEntry = entryId === id;
  const spec = nodeRegistry.get(data.nodeType);
  const issues = issuesByNode.get(id) ?? [];
  const errors = issues.filter((issue) => issue.severity === "error");
  const needsInput = errors.some((issue) => issue.code === "missing_value");
  const highlight = highlights.get(id) ?? null;
  const unsupported = !spec || data.typeVersion > spec.version;
  const description =
    typeof data.config.description === "string" ? data.config.description : "";
  const outputs = spec?.outputs ?? [];

  return (
    <div
      className={cn(
        "relative w-[210px] rounded-xl bg-[var(--console-surface)] text-left shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)] transition",
        selected && "ring-2 ring-[var(--console-accent)]",
        errors.length > 0 && !selected && "ring-2 ring-red-400",
        errors.length === 0 && issues.length > 0 && !selected && "ring-amber-400",
        highlight === "added" && "outline outline-2 outline-offset-2 outline-emerald-500",
        highlight === "changed" && "outline outline-2 outline-offset-2 outline-amber-500",
        unsupported && "opacity-70",
      )}
    >
      <div
        className={cn(
          "absolute inset-y-3 left-0 w-0.5 rounded-full",
          ACCENTS[spec?.category ?? ""] ?? "bg-[var(--console-faint)]",
        )}
      />
      {spec?.inputs.map((port) => (
        <Handle
          key={port.id}
          id={port.id}
          type="target"
          position={Position.Left}
          className="!size-2.5 !border-2 !border-white !bg-[var(--console-muted)]"
        />
      ))}
      {isEntry ? (
        <span className="absolute -top-2.5 left-3 inline-flex items-center gap-0.5 rounded-full bg-[var(--console-accent)] px-1.5 py-px text-[9px] font-semibold uppercase tracking-[0.06em] text-white">
          <Play className="size-2.5" aria-hidden />
          First step
        </span>
      ) : null}
      <div className="px-3 py-2.5 pl-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-[10px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
            <NodeIconGlyph icon={spec?.icon ?? ""} className="size-3" />
            {spec?.label ?? data.nodeType}
          </span>
          {errors.length > 0 ? (
            <span
              className="inline-flex items-center gap-0.5 text-[10px] font-medium text-red-600"
              title={errors.map((issue) => issue.message).join("\n")}
            >
              <AlertTriangle className="size-3" aria-hidden />
              {needsInput ? "Needs input" : errors.length}
            </span>
          ) : highlight ? (
            <span
              className={cn(
                "text-[10px] font-medium",
                highlight === "added" ? "text-emerald-600" : "text-amber-600",
              )}
            >
              {highlight === "added" ? "New" : "Changed"}
            </span>
          ) : null}
        </div>
        <p className="mt-1 truncate text-[13px] font-semibold tracking-tight text-[var(--console-ink)]">
          {nodeDisplayName(data.config, spec)}
        </p>
        {description ? (
          <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[var(--console-muted)]">
            {description}
          </p>
        ) : null}
        {unsupported ? (
          <p className="mt-1 text-[10px] text-amber-700">
            {spec ? "Saved by a newer version — read-only" : "Unknown node type"}
          </p>
        ) : null}
      </div>
      {outputs.length > 0 ? (
        <div className="space-y-1 border-t border-[var(--console-line)] px-3 py-1.5">
          {outputs.map((port) => {
            const ends =
              !connectedPorts.has(`${id}:${port.id}`) &&
              port.dataType === WORK_PORT &&
              (AUTO_END_OUTCOMES.includes(port.outcome) ||
                (data.endPorts ?? []).includes(port.id));
            return (
            <div key={port.id} className="relative flex justify-end">
              {ends ? (
                <span
                  className="mr-auto inline-flex items-center gap-0.5 text-[10px] text-[var(--console-faint)]"
                  title="Unconnected: finishes the flow"
                >
                  <Flag className="size-2.5" aria-hidden />
                  ends
                </span>
              ) : null}
              <span className="pr-1 text-[10px] text-[var(--console-muted)]">
                {port.label}
              </span>
              <Handle
                id={port.id}
                type="source"
                position={Position.Right}
                className={cn(
                  "!-right-[17px] !size-2.5 !border-2 !border-white",
                  port.outcome === "reject" || port.outcome === "failure"
                    ? "!bg-amber-500"
                    : "!bg-[var(--console-accent)]",
                )}
              />
            </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export const FlowNode = memo(function FlowNode(props: NodeProps<EditorNode>) {
  const Renderer = NODE_RENDERERS[props.data.nodeType] ?? GenericFlowNode;
  return <Renderer {...props} />;
});
