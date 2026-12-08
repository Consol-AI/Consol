"use client";

import "@xyflow/react/style.css";

import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import Link from "next/link";
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type FinalConnectionState,
  type OnNodesChange,
} from "@xyflow/react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Flag,
  History,
  LayoutGrid,
  Loader2,
  Maximize,
  Play,
  Redo2,
  Sparkles,
  Undo2,
  X,
} from "lucide-react";
import {
  draftCustomFlowAction,
  restoreCustomFlowVersionAction,
  saveCustomFlowAction,
} from "@/app/flow-actions";
import { ConfigFieldsForm, NodeConfigForm } from "@/components/flow-editor/config-form";
import {
  FlowCanvasContext,
  FlowNode,
  NodeIconGlyph,
  type NodeHighlight,
} from "@/components/flow-editor/flow-node";
import {
  buildTriggerElements,
  EDITOR_NODE_TYPE,
  elementsToGraph,
  graphToElements,
  isTriggerNode,
  isTriggerNodeId,
  TRIGGER_NODE_TYPE,
  triggerNodeId,
  type CanvasNode,
  type EditorEdge,
  type EditorNode,
  type FlowGraphMeta,
  type TriggerCanvasNode,
} from "@/components/flow-editor/rf-mapping";
import {
  TRIGGER_ICONS,
  TRIGGER_KIND_LABELS,
  TriggerNode,
} from "@/components/flow-editor/trigger-node";
import {
  TriggerCreateForm,
  TriggerDetails,
  TriggerKindIcon,
  type TriggerCreated,
} from "@/components/flow-triggers-panel";
import { Button } from "@/components/ui/button";
import type {
  CustomFlowSource,
  CustomFlowStatus,
  CustomFlowVersionSummary,
} from "@/lib/flows/custom";
import { TRIGGER_KIND_OPTIONS } from "@/lib/flows/trigger-kind-options";
import type { TriggerKind } from "@/lib/flows/trigger-kinds";
import type { FlowTriggerSummary } from "@/lib/flows/triggers";
import { diffGraphs, isEmptyDiff, type GraphDiff } from "@/lib/flows/graph/diff";
import { DEFAULT_FLOW_INPUTS, FLOW_INPUT_FIELDS } from "@/lib/flows/graph/inputs";
import { applyLayout } from "@/lib/flows/graph/layout";
import {
  availableNodeTypes,
  nodeDisplayName,
  nodeRegistry,
  WORK_PORT,
} from "@/lib/flows/graph/registry";
import {
  AUTO_END_OUTCOMES,
  FLOW_GRAPH_SCHEMA_VERSION,
  MANUAL_TRIGGER_ID,
  type FlowGraph,
  type FlowInputsConfig,
  type GraphNode,
  type GraphPosition,
  type ValidationIssue,
} from "@/lib/flows/graph/types";
import {
  checkConnection,
  hasErrors,
  hasUnsupportedNodes,
  resolveEntry,
  validateGraph,
} from "@/lib/flows/graph/validate";
import { formatRelativeTime } from "@/lib/issues/stage-meta";
import { cn } from "@/lib/utils";

const NODE_TYPES = { [EDITOR_NODE_TYPE]: FlowNode, [TRIGGER_NODE_TYPE]: TriggerNode };
const DRAG_MIME = "application/x-consol-node";
/** Palette drags of trigger kinds carry `trigger:<kind>` instead of a node type. */
const TRIGGER_DRAG_PREFIX = "trigger:";
const HISTORY_LIMIT = 50;
const TRIGGER_KINDS_LIST = Object.values(TRIGGER_KIND_OPTIONS);

/** Canvas-only state for trigger nodes (they aren't part of the graph). */
type TriggerViewState = Record<
  string,
  Pick<TriggerCanvasNode, "selected" | "dragging" | "measured">
>;

type CreatingTrigger = { kind: TriggerKind; position?: GraphPosition; key: number };

type OnCanvasNodesChange = OnNodesChange<CanvasNode>;

/** The canvas node an issue belongs to; start form issues live on Manual start. */
function issueTarget(issue: ValidationIssue): string | null {
  if (issue.nodeId) return issue.nodeId;
  if (issue.field?.startsWith("inputs.")) return triggerNodeId(MANUAL_TRIGGER_ID);
  return null;
}

function deselectTriggers(prev: TriggerViewState): TriggerViewState {
  return Object.fromEntries(
    Object.entries(prev).map(([id, view]) => [id, { ...view, selected: false }]),
  );
}

/** The graph for AI drafting: canvas layout of triggers is irrelevant there. */
function withoutTriggerLayout(graph: FlowGraph): FlowGraph {
  if (!graph.triggerLayout) return graph;
  const copy = { ...graph };
  delete copy.triggerLayout;
  return copy;
}

type Notice = { kind: "error" | "info" | "success"; text: string } | null;

type Proposal = {
  graph: FlowGraph;
  diff: GraphDiff | null;
  prompt: string;
  nodes: EditorNode[];
  edges: EditorEdge[];
  meta: FlowGraphMeta;
};

type SidePanel = "versions" | null;

export type FlowEditorProps = {
  flowId: string;
  /** Version-less key triggers use (`custom:<flowId>`). */
  flowKey: string;
  initialName: string;
  initialDescription: string;
  initialGraph: FlowGraph;
  initialStatus: CustomFlowStatus;
  initialSource: CustomFlowSource;
  versions: CustomFlowVersionSummary[];
  triggers: FlowTriggerSummary[];
  hasModel: boolean;
};

function saveKey(graph: FlowGraph, name: string, description: string): string {
  return JSON.stringify({ graph, name, description });
}

function uniqueId(base: string, taken: Set<string>): string {
  let n = 1;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 7);
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
  );
}

function sourceLabel(source: CustomFlowSource): string {
  switch (source) {
    case "ai":
      return "AI";
    case "ai+edited":
      return "AI + edits";
    case "restore":
      return "Restored";
    case "template":
      return "Template";
    default:
      return "Manual";
  }
}

export function FlowEditor(props: FlowEditorProps) {
  return (
    <ReactFlowProvider>
      <FlowEditorInner {...props} />
    </ReactFlowProvider>
  );
}

function FlowEditorInner({
  flowId,
  flowKey,
  initialName,
  initialDescription,
  initialGraph,
  initialStatus,
  initialSource,
  versions,
  triggers,
  hasModel,
}: FlowEditorProps) {
  const { fitView, screenToFlowPosition } = useReactFlow<CanvasNode, EditorEdge>();
  const canvasRef = useRef<HTMLDivElement>(null);
  const editKeyRef = useRef<string | null>(null);
  const clipboardRef = useRef<FlowGraph | null>(null);

  const initial = useMemo(() => graphToElements(initialGraph), [initialGraph]);
  const [nodes, setNodes] = useState<EditorNode[]>(initial.nodes);
  const [edges, setEdges] = useState<EditorEdge[]>(initial.edges);
  const [meta, setMeta] = useState<FlowGraphMeta>(initial.meta);
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const [status, setStatus] = useState<CustomFlowStatus>(initialStatus);
  const [source, setSource] = useState<CustomFlowSource>(initialSource);
  const [lastPrompt, setLastPrompt] = useState<string | null>(null);
  const [past, setPast] = useState<FlowGraph[]>([]);
  const [future, setFuture] = useState<FlowGraph[]>([]);
  const [savedKey, setSavedKey] = useState(() =>
    saveKey(
      elementsToGraph(initial.nodes, initial.edges, initial.meta),
      initialName,
      initialDescription,
    ),
  );
  const [notice, setNotice] = useState<Notice>(null);
  const [saving, setSaving] = useState<CustomFlowStatus | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [replaceAll, setReplaceAll] = useState(false);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [panel, setPanel] = useState<SidePanel>(null);
  const [restoring, setRestoring] = useState<string | null>(null);
  // Triggers are `flow_triggers` rows, saved immediately; only their canvas
  // positions are part of the graph (`meta.triggerLayout`).
  const [triggerList, setTriggerList] = useState<FlowTriggerSummary[]>(triggers);
  const [triggerView, setTriggerView] = useState<TriggerViewState>({});
  const [creatingTrigger, setCreatingTrigger] = useState<CreatingTrigger | null>(null);
  const [revealed, setRevealed] = useState<{ id: string; token: string } | null>(null);

  const graph = useMemo(() => elementsToGraph(nodes, edges, meta), [nodes, edges, meta]);
  const viewGraph = useMemo(
    () =>
      proposal ? elementsToGraph(proposal.nodes, proposal.edges, proposal.meta) : graph,
    [proposal, graph],
  );
  const issues = useMemo(() => validateGraph(viewGraph, nodeRegistry), [viewGraph]);
  const entry = useMemo(() => resolveEntry(viewGraph, nodeRegistry), [viewGraph]);
  const entryId = entry.ok ? entry.id : null;
  const flowInputs: FlowInputsConfig = meta.inputs ?? DEFAULT_FLOW_INPUTS;
  const unsupported = hasUnsupportedNodes(graph, nodeRegistry);
  const readOnly = proposal !== null || unsupported;
  const dirty = saveKey(graph, name, description) !== savedKey;

  const issuesByNode = useMemo(() => {
    const map = new Map<string, ValidationIssue[]>();
    for (const issue of issues) {
      if (!issue.nodeId) continue;
      map.set(issue.nodeId, [...(map.get(issue.nodeId) ?? []), issue]);
    }
    return map;
  }, [issues]);

  const highlights = useMemo(() => {
    const map = new Map<string, NodeHighlight>();
    if (proposal?.diff) {
      for (const id of proposal.diff.addedNodes) map.set(id, "added");
      for (const id of proposal.diff.changedNodes) map.set(id, "changed");
    }
    return map;
  }, [proposal]);

  const connectedPorts = useMemo(
    () => new Set(viewGraph.edges.map((e) => `${e.source}:${e.sourcePort}`)),
    [viewGraph],
  );

  const inputIssues = useMemo(
    () => issues.filter((issue) => issue.field?.startsWith("inputs.")),
    [issues],
  );

  const canvasContext = useMemo(
    () => ({ issuesByNode, highlights, entryId, connectedPorts, inputIssues }),
    [issuesByNode, highlights, entryId, connectedPorts, inputIssues],
  );

  const flowActive = status === "active";
  const triggerElements = useMemo(() => {
    const entryNode = entryId ? viewGraph.nodes.find((n) => n.id === entryId) : undefined;
    const entryPort = entryNode
      ? nodeRegistry.get(entryNode.type)?.inputs.find((p) => p.dataType === WORK_PORT)?.id
      : undefined;
    return buildTriggerElements({
      triggers: triggerList,
      steps: viewGraph.nodes,
      entryId,
      layout: meta.triggerLayout,
      flowActive,
      entryPort,
    });
  }, [triggerList, viewGraph, entryId, meta.triggerLayout, flowActive]);

  const triggerNodes = useMemo(
    () =>
      triggerElements.nodes.map((node): TriggerCanvasNode => {
        const view = triggerView[node.id];
        return view ? { ...node, ...view } : node;
      }),
    [triggerElements, triggerView],
  );

  const shownNodes = useMemo<CanvasNode[]>(
    () => [...triggerNodes, ...(proposal ? proposal.nodes : nodes)],
    [triggerNodes, proposal, nodes],
  );
  const shownEdges = useMemo(() => {
    const list = proposal ? proposal.edges : edges;
    const sourceNodes = new Map(
      (proposal ? proposal.nodes : nodes).map((n) => [n.id, n]),
    );
    const badEdges = new Set(issues.flatMap((i) => (i.edgeId ? [i.edgeId] : [])));
    const added = new Set(proposal?.diff?.addedEdges ?? []);
    const stepEdges = list.map((edge): EditorEdge => {
      const spec = nodeRegistry.get(sourceNodes.get(edge.source)?.data.nodeType ?? "");
      const port = spec?.outputs.find((p) => p.id === edge.sourceHandle);
      const loop = port?.outcome === "reject" || port?.outcome === "failure";
      const stroke = badEdges.has(edge.id)
        ? "#f87171"
        : added.has(edge.id)
          ? "#10b981"
          : loop
            ? "#f59e0b"
            : undefined;
      return {
        ...edge,
        label: port && port.outcome !== "default" ? port.label : undefined,
        labelStyle: { fontSize: 10, fill: "#52525b" },
        style: stroke ? { stroke, strokeWidth: 2 } : undefined,
        markerEnd: { type: MarkerType.ArrowClosed, color: stroke },
      };
    });
    const triggerEdges = triggerElements.edges.map((edge): EditorEdge => ({
      ...edge,
      style: { stroke: "#10b981", strokeDasharray: "5 4" },
      markerEnd: { type: MarkerType.ArrowClosed, color: "#10b981" },
    }));
    return [...triggerEdges, ...stepEdges];
  }, [proposal, edges, nodes, issues, triggerElements]);

  const selectedNodes = nodes.filter((node) => node.selected);
  const selectedTriggers = triggerNodes.filter((node) => node.selected);
  const selected =
    selectedNodes.length === 1 && selectedTriggers.length === 0 ? selectedNodes[0]! : null;
  const selectedSpec = selected ? nodeRegistry.get(selected.data.nodeType) : undefined;
  const selectedTrigger =
    selectedTriggers.length === 1 && selectedNodes.length === 0 ? selectedTriggers[0]! : null;
  const selectedTriggerRow = selectedTrigger
    ? triggerList.find((t) => t.id === selectedTrigger.data.triggerId) ?? null
    : null;
  const entryNode = entryId ? viewGraph.nodes.find((n) => n.id === entryId) : undefined;
  const entryName = entryNode
    ? nodeDisplayName(entryNode.config, nodeRegistry.get(entryNode.type))
    : null;

  const errorCount = issues.filter((i) => i.severity === "error").length;
  const warningCount = issues.length - errorCount;

  const categories = useMemo(() => {
    const groups = new Map<string, ReturnType<typeof nodeRegistry.list>>();
    for (const spec of availableNodeTypes(nodeRegistry)) {
      groups.set(spec.category, [...(groups.get(spec.category) ?? []), spec]);
    }
    return [...groups.entries()];
  }, []);

  // ---- history -------------------------------------------------------------

  function pushHistory() {
    setPast((prev) => [...prev.slice(-(HISTORY_LIMIT - 1)), graph]);
    setFuture([]);
    setSource((prev) => (prev === "ai" ? "ai+edited" : prev));
    editKeyRef.current = null;
  }

  function loadGraph(next: FlowGraph) {
    const elements = graphToElements(next);
    setNodes(elements.nodes);
    setEdges(elements.edges);
    setMeta(elements.meta);
  }

  function undo() {
    const previous = past.at(-1);
    if (!previous || readOnly) return;
    setPast((prev) => prev.slice(0, -1));
    setFuture((prev) => [graph, ...prev]);
    editKeyRef.current = null;
    loadGraph(previous);
  }

  function redo() {
    const next = future[0];
    if (!next || readOnly) return;
    setFuture((prev) => prev.slice(1));
    setPast((prev) => [...prev, graph]);
    editKeyRef.current = null;
    loadGraph(next);
  }

  // ---- canvas edits ----------------------------------------------------------

  function addNode(type: string, position?: { x: number; y: number }) {
    if (readOnly) return;
    const spec = nodeRegistry.get(type);
    if (!spec) return;
    let at = position;
    if (!at) {
      const rect = canvasRef.current?.getBoundingClientRect();
      at = rect
        ? screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 })
        : { x: 0, y: 0 };
      at = { x: at.x - 105 + (nodes.length % 5) * 16, y: at.y - 40 + (nodes.length % 5) * 16 };
    }
    const id = uniqueId(type.split(".").pop() ?? "node", new Set(nodes.map((n) => n.id)));
    pushHistory();
    setTriggerView(deselectTriggers);
    setCreatingTrigger(null);
    setNodes((prev) => [
      ...prev.map((n) => (n.selected ? { ...n, selected: false } : n)),
      {
        id,
        type: EDITOR_NODE_TYPE,
        position: at,
        selected: true,
        data: { nodeType: spec.type, typeVersion: spec.version, config: { ...spec.defaults } },
      },
    ]);
  }

  function updateConfig(nodeId: string, key: string, value: unknown) {
    if (readOnly) return;
    const editKey = `${nodeId}:${key}`;
    if (editKeyRef.current !== editKey) {
      pushHistory();
      editKeyRef.current = editKey;
    }
    setNodes((prev) =>
      prev.map((node) =>
        node.id === nodeId
          ? { ...node, data: { ...node.data, config: { ...node.data.config, [key]: value } } }
          : node,
      ),
    );
  }

  function updateInputs(key: string, value: unknown) {
    if (readOnly) return;
    const editKey = `inputs:${key}`;
    if (editKeyRef.current !== editKey) {
      pushHistory();
      editKeyRef.current = editKey;
    }
    setMeta((prev) => ({
      ...prev,
      inputs: { ...(prev.inputs ?? DEFAULT_FLOW_INPUTS), [key]: value },
    }));
  }

  function makeFirstStep(nodeId: string) {
    if (readOnly) return;
    pushHistory();
    setMeta((prev) => ({ ...prev, entry: nodeId }));
  }

  function setPortEnds(nodeId: string, portId: string, ends: boolean) {
    if (readOnly) return;
    pushHistory();
    setNodes((prev) =>
      prev.map((node) => {
        if (node.id !== nodeId) return node;
        const current = new Set(node.data.endPorts ?? []);
        if (ends) current.add(portId);
        else current.delete(portId);
        const endPorts = [...current].sort();
        return {
          ...node,
          data: { ...node.data, endPorts: endPorts.length ? endPorts : undefined },
        };
      }),
    );
  }

  function connectionFor(conn: Connection) {
    return {
      source: conn.source,
      sourcePort: conn.sourceHandle ?? "",
      target: conn.target,
      targetPort: conn.targetHandle ?? "",
    };
  }

  /** Trigger → step: only into a step's work input. */
  function checkTriggerConnection(conn: Connection): string | null {
    if (isTriggerNodeId(conn.target)) return "Triggers can't receive connections.";
    const target = graph.nodes.find((n) => n.id === conn.target);
    const spec = target ? nodeRegistry.get(target.type) : undefined;
    const port = spec?.inputs.find((p) => p.id === conn.targetHandle);
    if (!target || !spec || spec.role !== "step" || port?.dataType !== WORK_PORT) {
      return "Connect a trigger to a step's input to start work there.";
    }
    return null;
  }

  /**
   * Dragging a trigger's output onto a step makes it the first step. The
   * runtime has one entry, so every trigger moves with it.
   */
  function connectTrigger(conn: Connection) {
    const reason = checkTriggerConnection(conn);
    if (reason) {
      setNotice({ kind: "error", text: reason });
      return;
    }
    if (conn.target === entryId) return;
    makeFirstStep(conn.target);
    const target = graph.nodes.find((n) => n.id === conn.target);
    setNotice({
      kind: "info",
      text: `Work now starts at ${target ? nodeDisplayName(target.config, nodeRegistry.get(target.type)) : conn.target}. All triggers start at the same first step.`,
    });
  }

  function onConnect(conn: Connection) {
    if (readOnly) return;
    if (isTriggerNodeId(conn.source) || isTriggerNodeId(conn.target)) {
      connectTrigger(conn);
      return;
    }
    const edge = connectionFor(conn);
    const check = checkConnection(graph, edge, nodeRegistry);
    if (!check.ok) {
      setNotice({ kind: "error", text: check.reason });
      return;
    }
    pushHistory();
    setNotice(null);
    setEdges((prev) => [
      ...prev,
      {
        id: `e-${edge.source}-${edge.sourcePort}-${randomSuffix()}`,
        source: edge.source,
        target: edge.target,
        sourceHandle: edge.sourcePort,
        targetHandle: edge.targetPort,
      },
    ]);
  }

  /** Explain why a dropped connection was refused. */
  function onConnectEnd(_event: MouseEvent | TouchEvent, state: FinalConnectionState) {
    if (readOnly || !state.fromHandle || !state.toHandle || state.isValid !== false) return;
    if (state.fromHandle.type === state.toHandle.type) {
      setNotice({ kind: "error", text: "Connect an output (right side) to an input (left side)." });
      return;
    }
    const [from, to] =
      state.fromHandle.type === "source"
        ? [state.fromHandle, state.toHandle]
        : [state.toHandle, state.fromHandle];
    if (isTriggerNodeId(from.nodeId) || isTriggerNodeId(to.nodeId)) {
      const reason = checkTriggerConnection({
        source: from.nodeId,
        sourceHandle: from.id ?? null,
        target: to.nodeId,
        targetHandle: to.id ?? null,
      });
      if (reason) setNotice({ kind: "error", text: reason });
      return;
    }
    const check = checkConnection(
      graph,
      { source: from.nodeId, sourcePort: from.id ?? "", target: to.nodeId, targetPort: to.id ?? "" },
      nodeRegistry,
    );
    if (!check.ok) setNotice({ kind: "error", text: check.reason });
  }

  function copySelection() {
    const ids = new Set(selectedNodes.map((n) => n.id));
    if (!ids.size) return;
    clipboardRef.current = {
      schemaVersion: FLOW_GRAPH_SCHEMA_VERSION,
      nodes: graph.nodes.filter((n) => ids.has(n.id)),
      edges: graph.edges.filter((e) => ids.has(e.source) && ids.has(e.target)),
    };
  }

  function paste() {
    const clip = clipboardRef.current;
    if (!clip || readOnly) return;
    const taken = new Set(nodes.map((n) => n.id));
    const idMap = new Map<string, string>();
    const pasted: GraphNode[] = clip.nodes.map((node) => {
      const id = uniqueId(node.type.split(".").pop() ?? "node", taken);
      taken.add(id);
      idMap.set(node.id, id);
      return { ...node, id, position: { x: node.position.x + 40, y: node.position.y + 40 } };
    });
    const pastedElements = graphToElements({
      schemaVersion: FLOW_GRAPH_SCHEMA_VERSION,
      nodes: pasted,
      edges: clip.edges.map((edge) => ({
        ...edge,
        id: `e-${idMap.get(edge.source)}-${edge.sourcePort}-${randomSuffix()}`,
        source: idMap.get(edge.source)!,
        target: idMap.get(edge.target)!,
      })),
    });
    pushHistory();
    setNodes((prev) => [
      ...prev.map((n) => (n.selected ? { ...n, selected: false } : n)),
      ...pastedElements.nodes.map((n) => ({ ...n, selected: true })),
    ]);
    setEdges((prev) => [...prev, ...pastedElements.edges]);
    clipboardRef.current = {
      ...clip,
      nodes: clip.nodes.map((n) => ({ ...n, position: { x: n.position.x + 40, y: n.position.y + 40 } })),
    };
  }

  function autoArrange() {
    if (readOnly) return;
    pushHistory();
    // Triggers drop their saved positions and re-stack beside the first step.
    loadGraph(withoutTriggerLayout(applyLayout(graph, entryId ?? undefined)));
    setTimeout(() => void fitView({ padding: 0.2, duration: 250 }), 50);
  }

  function selectOnly(nodeId: string) {
    setNodes((prev) => prev.map((n) => ({ ...n, selected: n.id === nodeId })));
    setTriggerView((prev) => {
      const next = deselectTriggers(prev);
      if (isTriggerNodeId(nodeId)) next[nodeId] = { ...next[nodeId], selected: true };
      return next;
    });
  }

  function focusNode(nodeId: string) {
    selectOnly(nodeId);
    setCreatingTrigger(null);
    void fitView({ nodes: [{ id: nodeId }], padding: 0.6, duration: 250, maxZoom: 1.2 });
  }

  /** Open the inspector's create form; the row is only created on confirm. */
  function startCreateTrigger(kind: TriggerKind, position?: GraphPosition) {
    if (readOnly) return;
    setPanel(null);
    setNodes((prev) => prev.map((n) => (n.selected ? { ...n, selected: false } : n)));
    setTriggerView(deselectTriggers);
    // A new key remounts an already-open form with the chosen kind.
    setCreatingTrigger((prev) => ({ kind, position, key: (prev?.key ?? 0) + 1 }));
  }

  function onTriggerCreated({ triggers: next, created, token }: TriggerCreated) {
    const placement = creatingTrigger?.position;
    setTriggerList(next);
    setCreatingTrigger(null);
    if (!created) return;
    if (token) setRevealed({ id: created.id, token });
    if (placement) {
      pushHistory();
      setMeta((prev) => ({
        ...prev,
        triggerLayout: { ...prev.triggerLayout, [created.id]: placement },
      }));
    }
    selectOnly(triggerNodeId(created.id));
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    const type = event.dataTransfer.getData(DRAG_MIME);
    if (!type) return;
    event.preventDefault();
    const at = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    if (type.startsWith(TRIGGER_DRAG_PREFIX)) {
      const kind = type.slice(TRIGGER_DRAG_PREFIX.length);
      if (kind in TRIGGER_KIND_OPTIONS) {
        startCreateTrigger(kind as TriggerKind, { x: at.x - 105, y: at.y - 30 });
      }
      return;
    }
    addNode(type, { x: at.x - 105, y: at.y - 30 });
  }

  /**
   * Trigger nodes aren't in `nodes`: their selection and size live in
   * `triggerView`, and dragging one writes `meta.triggerLayout`.
   */
  function applyTriggerChanges(changes: Parameters<OnCanvasNodesChange>[0]) {
    const next = changes.applyTo(triggerNodes);
    const view: TriggerViewState = {};
    const moved: Record<string, GraphPosition> = {};
    const before = new Map(triggerNodes.map((n) => [n.id, n]));
    for (const node of next) {
      if (!isTriggerNode(node)) continue;
      view[node.id] = { selected: node.selected, dragging: node.dragging, measured: node.measured };
      const prior = before.get(node.id);
      if (
        prior &&
        (prior.position.x !== node.position.x || prior.position.y !== node.position.y)
      ) {
        moved[node.data.triggerId] = node.position;
      }
    }
    setTriggerView(view);
    if (Object.keys(moved).length && !readOnly) {
      setMeta((prev) => ({ ...prev, triggerLayout: { ...prev.triggerLayout, ...moved } }));
    }
  }

  // ---- server round-trips ---------------------------------------------------

  async function save(nextStatus: CustomFlowStatus) {
    if (proposal || saving) return;
    if (nextStatus === "active" && hasErrors(issues)) {
      setNotice({
        kind: "error",
        text: "Fix the highlighted errors before activating, or save as a draft.",
      });
      return;
    }
    setSaving(nextStatus);
    // Drop positions of triggers that were deleted since the last save.
    const live = new Set([MANUAL_TRIGGER_ID, ...triggerList.map((t) => t.id)]);
    const layout = Object.entries(graph.triggerLayout ?? {}).filter(([id]) => live.has(id));
    const toSave: FlowGraph = withoutTriggerLayout(graph);
    if (layout.length) toSave.triggerLayout = Object.fromEntries(layout);
    try {
      const result = await saveCustomFlowAction({
        flowId,
        name,
        description,
        graph: toSave,
        status: nextStatus,
        source,
        prompt: lastPrompt,
      });
      if (!result.ok) {
        setNotice({ kind: "error", text: result.error });
        return;
      }
      setMeta((prev) => ({ ...prev, triggerLayout: toSave.triggerLayout }));
      setSavedKey(saveKey(toSave, name, description));
      setStatus(result.status);
      setSource("manual");
      setLastPrompt(null);
      setNotice({
        kind: "success",
        text:
          result.status === "active"
            ? `Saved v${result.versionNumber} — active and ready to start from Work.`
            : `Saved v${result.versionNumber} as a draft.`,
      });
    } catch {
      setNotice({ kind: "error", text: "Couldn't save. Check your connection and try again." });
    } finally {
      setSaving(null);
    }
  }

  async function restore(version: CustomFlowVersionSummary) {
    if (dirty && !window.confirm("Discard unsaved changes and restore this version?")) return;
    setRestoring(version.id);
    try {
      const result = await restoreCustomFlowVersionAction({ flowId, versionId: version.id });
      if (!result.ok) {
        setNotice({ kind: "error", text: result.error });
        return;
      }
      pushHistory();
      loadGraph(result.graph);
      setStatus(result.status);
      setSource("manual");
      setSavedKey(saveKey(result.graph, name, description));
      setNotice({
        kind: "success",
        text: `Restored v${version.versionNumber} as v${result.versionNumber}.`,
      });
      setTimeout(() => void fitView({ padding: 0.2, duration: 250 }), 50);
    } finally {
      setRestoring(null);
    }
  }

  async function draft() {
    const text = prompt.trim();
    if (!text || drafting || proposal) return;
    setDrafting(true);
    setNotice(null);
    try {
      // Starting over keeps the flow's start form settings.
      const empty: FlowGraph = {
        schemaVersion: FLOW_GRAPH_SCHEMA_VERSION,
        nodes: [],
        edges: [],
        ...(meta.inputs ? { inputs: meta.inputs } : {}),
      };
      const result = await draftCustomFlowAction({
        flowId,
        prompt: text,
        graph: replaceAll ? empty : withoutTriggerLayout(graph),
      });
      if (!result.ok) {
        setNotice({ kind: "error", text: `${result.error} Your flow is unchanged.` });
        return;
      }
      const diff = replaceAll ? null : diffGraphs(graph, result.graph);
      if (diff && isEmptyDiff(diff)) {
        setNotice({ kind: "info", text: "The draft didn't change anything." });
        return;
      }
      const elements = graphToElements(result.graph);
      setProposal({ graph: result.graph, diff, prompt: text, ...elements });
      setTimeout(() => void fitView({ padding: 0.2, duration: 250 }), 50);
    } catch {
      setNotice({ kind: "error", text: "Drafting failed. Your flow is unchanged." });
    } finally {
      setDrafting(false);
    }
  }

  function acceptProposal() {
    if (!proposal) return;
    pushHistory();
    // Drafts never include triggers; keep where they sit on the canvas.
    loadGraph(
      elementsToGraph(proposal.nodes, proposal.edges, {
        ...proposal.meta,
        triggerLayout: meta.triggerLayout,
      }),
    );
    setSource("ai");
    setLastPrompt(proposal.prompt);
    setProposal(null);
    setPrompt("");
    setReplaceAll(false);
    const missing = validateGraph(proposal.graph, nodeRegistry).filter(
      (i) => i.code === "missing_value",
    ).length;
    setNotice({
      kind: "info",
      text: missing
        ? `Draft applied. ${missing} value${missing === 1 ? "" : "s"} need${missing === 1 ? "s" : ""} your input — look for “Needs input”. Undo to revert.`
        : "Draft applied. Review it, then save. Undo to revert.",
    });
  }

  function rejectProposal() {
    setProposal(null);
    setNotice({ kind: "info", text: "Draft discarded. Your flow is unchanged." });
    setTimeout(() => void fitView({ padding: 0.2, duration: 250 }), 50);
  }

  // Keyboard shortcuts (undo/redo/copy/paste/save). The handler is re-bound
  // each render so it always sees current state.
  const keyHandler = useRef<(event: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keyHandler.current = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return;
      const mod = event.metaKey || event.ctrlKey;
      if (!mod) return;
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) {
        event.preventDefault();
        undo();
      } else if ((key === "z" && event.shiftKey) || key === "y") {
        event.preventDefault();
        redo();
      } else if (key === "c") {
        copySelection();
      } else if (key === "v") {
        event.preventDefault();
        paste();
      } else if (key === "s") {
        event.preventDefault();
        void save("draft");
      }
    };
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => keyHandler.current(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const removedNames = proposal?.diff
    ? proposal.diff.removedNodes.map((id) => {
        const node = graph.nodes.find((n) => n.id === id);
        return node ? nodeDisplayName(node.config, nodeRegistry.get(node.type)) : id;
      })
    : [];

  // ---- render --------------------------------------------------------------

  return (
    <div className="flex min-h-[560px] flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-[var(--console-line)] bg-[var(--console-surface)] px-4 py-2.5">
        <Link
          href="/app/flows"
          className="inline-flex items-center gap-1 text-[12px] text-[var(--console-faint)] transition hover:text-[var(--console-accent)]"
        >
          <ArrowLeft className="size-3" />
          Flows
        </Link>
        <div className="flex min-w-0 flex-1 flex-col">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={80}
            aria-label="Flow name"
            className="min-w-0 bg-transparent text-[15px] font-semibold tracking-tight text-[var(--console-ink)] outline-none"
          />
          <input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={600}
            placeholder="Add a description"
            aria-label="Flow description"
            className="min-w-0 bg-transparent text-[12px] text-[var(--console-muted)] outline-none placeholder:text-[var(--console-faint)]"
          />
        </div>
        <span
          className={cn(
            "rounded-md px-1.5 py-0.5 text-[10px] font-medium",
            status === "active"
              ? "bg-emerald-50 text-emerald-700"
              : "bg-[var(--console-panel)] text-[var(--console-muted)]",
          )}
        >
          {status === "active" ? "Active" : "Draft"}
        </span>
        {dirty ? (
          <span className="text-[11px] text-[var(--console-faint)]">Unsaved changes</span>
        ) : null}
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon-sm" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!past.length || readOnly} onClick={undo}>
            <Undo2 />
          </Button>
          <Button variant="ghost" size="icon-sm" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={!future.length || readOnly} onClick={redo}>
            <Redo2 />
          </Button>
          <Button variant="ghost" size="icon-sm" title="Auto-arrange" aria-label="Auto-arrange" disabled={readOnly} onClick={autoArrange}>
            <LayoutGrid />
          </Button>
          <Button variant="ghost" size="icon-sm" title="Zoom to fit" aria-label="Zoom to fit" onClick={() => void fitView({ padding: 0.2, duration: 250 })}>
            <Maximize />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            title="Version history"
            aria-label="Version history"
            aria-pressed={panel === "versions"}
            onClick={() => setPanel((p) => (p === "versions" ? null : "versions"))}
          >
            <History />
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            className="h-8 border-[var(--console-line)] text-[12px]"
            disabled={Boolean(saving) || readOnly}
            onClick={() => void save("draft")}
          >
            {saving === "draft" ? <Loader2 className="animate-spin" /> : null}
            Save draft
          </Button>
          <Button
            className="h-8 bg-primary text-[12px] text-primary-foreground hover:bg-[var(--console-accent-hover)]"
            disabled={Boolean(saving) || readOnly || errorCount > 0}
            title={errorCount > 0 ? "Fix errors to activate" : undefined}
            onClick={() => void save("active")}
          >
            {saving === "active" ? <Loader2 className="animate-spin" /> : <Check />}
            Save &amp; activate
          </Button>
        </div>
      </header>

      {notice ? (
        <div
          role="status"
          className={cn(
            "flex items-start justify-between gap-3 px-4 py-2 text-[12px]",
            notice.kind === "error" && "bg-red-50 text-red-700",
            notice.kind === "success" && "bg-emerald-50 text-emerald-800",
            notice.kind === "info" && "bg-[var(--console-accent-soft)] text-[var(--console-accent)]",
          )}
        >
          <span>{notice.text}</span>
          <button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}>
            <X className="size-3.5" />
          </button>
        </div>
      ) : null}
      {unsupported ? (
        <div className="flex items-center gap-2 bg-amber-50 px-4 py-2 text-[12px] text-amber-800">
          <AlertTriangle className="size-3.5" />
          This flow uses node types this version of Consol can&apos;t edit. It&apos;s shown read-only.
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-[200px] shrink-0 overflow-y-auto border-r border-[var(--console-line)] bg-[var(--console-surface)] p-3 md:block">
          <div className="mb-4">
            <p className="mb-1.5 text-[10px] font-medium uppercase tracking-[0.08em] text-[var(--console-faint)]">
              Triggers
            </p>
            <ul className="space-y-1">
              {TRIGGER_KINDS_LIST.map((option) => (
                <li key={option.kind}>
                  <button
                    type="button"
                    draggable={!readOnly}
                    disabled={readOnly}
                    onDragStart={(event) => {
                      event.dataTransfer.setData(DRAG_MIME, `${TRIGGER_DRAG_PREFIX}${option.kind}`);
                      event.dataTransfer.effectAllowed = "move";
                    }}
                    onClick={() => startCreateTrigger(option.kind)}
                    title={option.description}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] text-[var(--console-ink)] ring-1 ring-[var(--console-line)] transition hover:bg-[var(--console-hover)] hover:ring-emerald-500 disabled:opacity-50"
                  >
                    <TriggerKindIcon kind={option.kind} className="size-3.5 text-emerald-600" />
                    {option.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          {categories.map(([category, specs]) => (
            <div key={category} className="mb-4">
              <p className="mb-1.5 text-[10px] font-medium uppercase tracking-[0.08em] text-[var(--console-faint)]">
                {category}
              </p>
              <ul className="space-y-1">
                {specs.map((spec) => {
                  return (
                    <li key={spec.type}>
                      <button
                        type="button"
                        draggable={!readOnly}
                        disabled={readOnly}
                        onDragStart={(event) => {
                          event.dataTransfer.setData(DRAG_MIME, spec.type);
                          event.dataTransfer.effectAllowed = "move";
                        }}
                        onClick={() => addNode(spec.type)}
                        title={spec.description}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] text-[var(--console-ink)] ring-1 ring-[var(--console-line)] transition hover:bg-[var(--console-hover)] hover:ring-[var(--console-accent)] disabled:opacity-50"
                      >
                        <NodeIconGlyph icon={spec.icon} className="size-3.5 text-[var(--console-muted)]" />
                        {spec.label}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <p className="text-[11px] leading-relaxed text-[var(--console-faint)]">
            Click or drag to add. Drag from an output to an input to connect;
            drag a trigger onto a step to start work there. Backspace deletes
            steps (delete triggers from their settings); Ctrl+C / Ctrl+V copies.
          </p>
        </aside>

        <div className="relative flex min-w-0 flex-1 flex-col">
          <div
            ref={canvasRef}
            className="min-h-0 flex-1"
            onDragOver={(event) => {
              if (event.dataTransfer.types.includes(DRAG_MIME)) {
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
              }
            }}
            onDrop={onDrop}
          >
            <FlowCanvasContext.Provider value={canvasContext}>
              <ReactFlow<CanvasNode, EditorEdge>
                nodes={shownNodes}
                edges={shownEdges}
                nodeTypes={NODE_TYPES}
                onNodesChange={(changes) => {
                  if (changes.getByType("select").some((change) => change.selected)) {
                    setCreatingTrigger(null);
                  }
                  applyTriggerChanges(changes);
                  const steps = (list: EditorNode[]) =>
                    changes
                      .applyTo(list)
                      .filter((node): node is EditorNode => !isTriggerNode(node));
                  if (proposal) {
                    setProposal((prev) => (prev ? { ...prev, nodes: steps(prev.nodes) } : prev));
                  } else {
                    setNodes(steps);
                  }
                }}
                onEdgesChange={(changes) => {
                  if (proposal) return;
                  setEdges((prev) => changes.applyTo(prev));
                }}
                onBeforeDelete={async () => {
                  if (readOnly) return false;
                  pushHistory();
                  return true;
                }}
                onNodeDragStart={() => {
                  if (!readOnly) pushHistory();
                }}
                onConnect={onConnect}
                onConnectEnd={onConnectEnd}
                isValidConnection={(conn) =>
                  isTriggerNodeId(conn.source) || isTriggerNodeId(conn.target)
                    ? checkTriggerConnection({
                        source: conn.source,
                        sourceHandle: conn.sourceHandle ?? null,
                        target: conn.target,
                        targetHandle: conn.targetHandle ?? null,
                      }) === null
                    : checkConnection(
                        graph,
                        {
                          source: conn.source,
                          sourcePort: conn.sourceHandle ?? "",
                          target: conn.target,
                          targetPort: conn.targetHandle ?? "",
                        },
                        nodeRegistry,
                      ).ok
                }
                nodesDraggable={!readOnly}
                nodesConnectable={!readOnly}
                edgesReconnectable={false}
                deleteKeyCode={readOnly ? null : ["Backspace", "Delete"]}
                fitView
                fitViewOptions={{ padding: 0.2 }}
                minZoom={0.2}
              >
                <Background gap={20} size={1} />
                <Controls showInteractive={false} />
                <MiniMap pannable zoomable className="!hidden lg:!block" />
              </ReactFlow>
            </FlowCanvasContext.Provider>
          </div>

          {proposal ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--console-line)] bg-[var(--console-accent-soft)] px-4 py-2.5 text-[12px]">
              <div className="min-w-0 text-[var(--console-ink)]">
                <p className="font-medium">Proposed flow — nothing is saved until you accept.</p>
                {proposal.diff ? (
                  <p className="mt-0.5 text-[var(--console-muted)]">
                    <span className="text-emerald-700">{proposal.diff.addedNodes.length} added</span>
                    {" · "}
                    <span className="text-amber-700">{proposal.diff.changedNodes.length} changed</span>
                    {" · "}
                    <span className="text-red-700">
                      {proposal.diff.removedNodes.length} removed
                      {removedNames.length ? ` (${removedNames.join(", ")})` : ""}
                    </span>
                  </p>
                ) : (
                  <p className="mt-0.5 text-[var(--console-muted)]">Replaces the whole canvas.</p>
                )}
              </div>
              <div className="flex gap-2">
                <Button variant="outline" className="h-8 border-[var(--console-line)] bg-white text-[12px]" onClick={rejectProposal}>
                  Reject
                </Button>
                <Button className="h-8 bg-primary text-[12px] text-primary-foreground hover:bg-[var(--console-accent-hover)]" onClick={acceptProposal}>
                  <Check />
                  Accept
                </Button>
              </div>
            </div>
          ) : null}

          <form
            className="flex items-end gap-2 border-t border-[var(--console-line)] bg-[var(--console-surface)] px-4 py-2.5"
            onSubmit={(event) => {
              event.preventDefault();
              void draft();
            }}
          >
            <div className="min-w-0 flex-1">
              <textarea
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void draft();
                  }
                }}
                rows={1}
                disabled={!hasModel || drafting || proposal !== null}
                placeholder={
                  hasModel
                    ? "Describe the flow, or a change — e.g. “add a human review before build, and loop back to spec on reject”"
                    : "Set a model API key to draft flows from a description"
                }
                aria-label="Describe the flow"
                className="max-h-32 min-h-9 w-full resize-y rounded-lg border border-[var(--console-line)] bg-white px-3 py-2 text-[12px] outline-none placeholder:text-[var(--console-faint)] focus:border-[var(--console-accent)] disabled:bg-[var(--console-panel)]"
              />
              <label className="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--console-muted)]">
                <input
                  type="checkbox"
                  checked={replaceAll}
                  onChange={(event) => setReplaceAll(event.target.checked)}
                  className="accent-[var(--console-accent)]"
                />
                Start over (replace the whole flow)
              </label>
            </div>
            <Button
              type="submit"
              className="mb-5 h-9 gap-1.5 bg-[var(--console-accent)] text-[12px] text-white hover:bg-[var(--console-accent-hover)]"
              disabled={!hasModel || drafting || !prompt.trim() || proposal !== null}
            >
              {drafting ? <Loader2 className="animate-spin" /> : <Sparkles />}
              {drafting ? "Drafting…" : "Draft"}
            </Button>
          </form>
        </div>

        <aside className="hidden w-[300px] shrink-0 overflow-y-auto border-l border-[var(--console-line)] bg-[var(--console-surface)] lg:block">
          {panel === "versions" ? (
            <section className="p-4">
              <h2 className="text-[13px] font-semibold text-[var(--console-ink)]">Version history</h2>
              <p className="mt-0.5 text-[11px] text-[var(--console-muted)]">
                Every save is kept. Restoring copies a version forward.
              </p>
              <ul className="mt-3 space-y-1.5">
                {versions.map((version) => (
                  <li
                    key={version.id}
                    className="flex items-start justify-between gap-2 rounded-lg px-2.5 py-2 ring-1 ring-[var(--console-line)]"
                  >
                    <div className="min-w-0">
                      <p className="text-[12px] font-medium text-[var(--console-ink)]">
                        v{version.versionNumber}
                        <span className="ml-1.5 font-normal text-[var(--console-faint)]">
                          {sourceLabel(version.source)} · {version.status}
                        </span>
                      </p>
                      <p className="text-[11px] text-[var(--console-faint)]">
                        {formatRelativeTime(version.createdAt)}
                      </p>
                      {version.prompt ? (
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-[var(--console-muted)]">
                          “{version.prompt}”
                        </p>
                      ) : null}
                    </div>
                    {version.current ? (
                      <span className="text-[10px] font-medium text-[var(--console-accent)]">Current</span>
                    ) : (
                      <Button
                        variant="outline"
                        size="xs"
                        className="border-[var(--console-line)]"
                        disabled={restoring !== null || proposal !== null}
                        onClick={() => void restore(version)}
                      >
                        {restoring === version.id ? <Loader2 className="animate-spin" /> : null}
                        Restore
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ) : creatingTrigger && !readOnly ? (
            <section className="p-4">
              <p className="text-[10px] font-medium uppercase tracking-[0.08em] text-[var(--console-faint)]">
                New trigger
              </p>
              <h2 className="mt-0.5 text-[13px] font-semibold text-[var(--console-ink)]">
                Add a {TRIGGER_KIND_OPTIONS[creatingTrigger.kind].label} trigger
              </h2>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--console-muted)]">
                {TRIGGER_KIND_OPTIONS[creatingTrigger.kind].description} Trigger
                changes apply immediately — they don&apos;t wait for Save.
              </p>
              <TriggerCreateForm
                key={creatingTrigger.key}
                className="mt-3"
                flowKey={flowKey}
                existing={triggerList}
                initialKind={creatingTrigger.kind}
                collectsRepo={flowInputs.collectRepo}
                onCancel={() => setCreatingTrigger(null)}
                onCreated={onTriggerCreated}
              />
            </section>
          ) : selectedTrigger ? (
            <section className="p-4">
              <p className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-[0.08em] text-[var(--console-faint)]">
                {(() => {
                  const Icon = TRIGGER_ICONS[selectedTrigger.data.kind];
                  return <Icon className="size-3" aria-hidden />;
                })()}
                Trigger · {TRIGGER_KIND_LABELS[selectedTrigger.data.kind]}
              </p>
              <div className="mt-3 rounded-lg p-2.5 text-[11px] ring-1 ring-[var(--console-line)]">
                {entryName ? (
                  <p className="flex items-center gap-1.5 font-medium text-[var(--console-accent)]">
                    <Play className="size-3" aria-hidden />
                    Starts work at {entryName}
                  </p>
                ) : (
                  <p className="text-amber-800">
                    Not connected. Drag this trigger&apos;s output onto a step to
                    start work there.
                  </p>
                )}
                <p className="mt-1 text-[var(--console-faint)]">
                  Every trigger starts at the same first step; dragging any
                  trigger onto another step moves them all.
                </p>
              </div>
              {selectedTrigger.data.kind === "manual" ? (
                <div className="mt-4">
                  <h2 className="text-[13px] font-semibold text-[var(--console-ink)]">Manual start</h2>
                  <p className="mt-0.5 mb-3 text-[11px] text-[var(--console-muted)]">
                    People start this flow by hand from Work with this start
                    form: a title, a brief, and optionally a repository.
                    Schedule and API triggers provide the same inputs. Manual
                    start is always available and can&apos;t be removed.
                    {flowActive ? "" : " Paused until the flow is saved & activated."}
                  </p>
                  <ConfigFieldsForm
                    fields={FLOW_INPUT_FIELDS}
                    values={flowInputs as unknown as Record<string, unknown>}
                    issues={inputIssues.map((i) => ({
                      ...i,
                      field: i.field!.slice("inputs.".length),
                    }))}
                    readOnly={readOnly}
                    idPrefix="inputs"
                    onChange={updateInputs}
                  />
                  <p className="mt-3 text-[11px] text-[var(--console-faint)]">
                    Start form changes are part of the flow — Save to apply them.
                  </p>
                </div>
              ) : selectedTriggerRow ? (
                <div className="mt-4">
                  <p className="mb-2 rounded-md bg-[var(--console-accent-soft)] px-2 py-1.5 text-[11px] text-[var(--console-accent)]">
                    Trigger changes apply immediately — they don&apos;t wait for Save.
                  </p>
                  <TriggerDetails
                    key={selectedTriggerRow.id}
                    trigger={selectedTriggerRow}
                    flowActive={flowActive}
                    readOnly={readOnly}
                    token={revealed?.id === selectedTriggerRow.id ? revealed.token : null}
                    onToken={(token) => setRevealed({ id: selectedTriggerRow.id, token })}
                    onChange={setTriggerList}
                  />
                </div>
              ) : null}
            </section>
          ) : selected && selectedSpec ? (
            <section className="p-4">
              <p className="text-[10px] font-medium uppercase tracking-[0.08em] text-[var(--console-faint)]">
                {selectedSpec.label}
              </p>
              <h2 className="mt-0.5 text-[13px] font-semibold text-[var(--console-ink)]">
                {nodeDisplayName(selected.data.config, selectedSpec)}
              </h2>
              <p className="mt-1 text-[11px] leading-relaxed text-[var(--console-muted)]">
                {selectedSpec.description}
              </p>
              {selectedSpec.role === "step" && !selectedSpec.deprecated ? (
                <div className="mt-3 space-y-2 rounded-lg p-2.5 ring-1 ring-[var(--console-line)]">
                  {entryId === selected.id ? (
                    <p className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--console-accent)]">
                      <Play className="size-3" aria-hidden />
                      First step — work starts here
                    </p>
                  ) : (
                    <Button
                      variant="outline"
                      size="xs"
                      className="border-[var(--console-line)]"
                      disabled={readOnly}
                      onClick={() => makeFirstStep(selected.id)}
                    >
                      <Play />
                      Make first step
                    </Button>
                  )}
                  {selectedSpec.outputs
                    .filter((port) => port.dataType === WORK_PORT)
                    .map((port) => {
                      const connected = connectedPorts.has(`${selected.id}:${port.id}`);
                      const auto = AUTO_END_OUTCOMES.includes(port.outcome);
                      const ends = (selected.data.endPorts ?? []).includes(port.id);
                      return (
                        <div
                          key={port.id}
                          className="flex items-center justify-between gap-2 text-[11px] text-[var(--console-muted)]"
                        >
                          <span className="flex items-center gap-1">
                            <Flag className="size-3" aria-hidden />
                            {port.label}
                          </span>
                          {connected ? (
                            <span className="text-[var(--console-faint)]">Connected</span>
                          ) : auto ? (
                            <span>Ends the flow</span>
                          ) : (
                            <label className="flex items-center gap-1.5">
                              <input
                                type="checkbox"
                                className="accent-[var(--console-accent)]"
                                checked={ends}
                                disabled={readOnly}
                                onChange={(event) =>
                                  setPortEnds(selected.id, port.id, event.target.checked)
                                }
                              />
                              End flow
                            </label>
                          )}
                        </div>
                      );
                    })}
                </div>
              ) : null}
              <div className="mt-4">
                <NodeConfigForm
                  spec={selectedSpec}
                  config={selected.data.config}
                  issues={issuesByNode.get(selected.id) ?? []}
                  readOnly={readOnly || selected.data.typeVersion > selectedSpec.version}
                  onChange={(key, value) => updateConfig(selected.id, key, value)}
                />
              </div>
            </section>
          ) : (
            <section className="p-4">
              <h2 className="text-[13px] font-semibold text-[var(--console-ink)]">Checks</h2>
              <p className="mt-0.5 text-[11px] text-[var(--console-muted)]">
                {errorCount === 0 && warningCount === 0
                  ? "No problems — this flow can be activated."
                  : `${errorCount} error${errorCount === 1 ? "" : "s"}, ${warningCount} warning${warningCount === 1 ? "" : "s"}. Errors block activation; drafts can still be saved.`}
              </p>
              {!entry.ok && entry.candidates.length > 1 && !readOnly ? (
                <div className="mt-3 rounded-md bg-[var(--console-panel)] p-2 text-[11px] text-[var(--console-muted)]">
                  <p>Where should work start?</p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {entry.candidates.map((id) => {
                      const node = graph.nodes.find((n) => n.id === id);
                      return (
                        <Button
                          key={id}
                          variant="outline"
                          size="xs"
                          className="border-[var(--console-line)] bg-white"
                          onClick={() => makeFirstStep(id)}
                        >
                          <Play />
                          {node ? nodeDisplayName(node.config, nodeRegistry.get(node.type)) : id}
                        </Button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
              <ul className="mt-3 space-y-1.5">
                {issues.map((issue, index) => (
                  <li key={`${issue.code}-${issue.nodeId ?? issue.edgeId ?? ""}-${index}`}>
                    <button
                      type="button"
                      disabled={!issueTarget(issue) || proposal !== null}
                      onClick={() => {
                        const target = issueTarget(issue);
                        if (target) focusNode(target);
                      }}
                      className={cn(
                        "w-full rounded-md px-2 py-1.5 text-left text-[11px] leading-snug ring-1",
                        issue.severity === "error"
                          ? "bg-red-50 text-red-700 ring-red-100"
                          : "bg-amber-50 text-amber-800 ring-amber-100",
                      )}
                    >
                      {issue.message}
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-[11px] text-[var(--console-faint)]">
                Select a node to edit its settings. Work starts where the
                triggers connect and finishes at any output left unconnected.
                Select Manual start to edit the start form.
              </p>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
