import type { FlowStage } from "@/lib/flows/types";

/**
 * User-editable flows are stored as a graph of typed nodes. The graph is our
 * own JSON (not React Flow state) and compiles to the stage/transition
 * `FlowDefinition` the runtime already executes.
 */
/**
 * v1: an explicit `flow.start` trigger node and `flow.done` terminal nodes.
 * v2: no Start/Done — the flow has a first step (`entry`), flow-level start
 *     form settings (`inputs`), and unconnected outputs end the flow.
 * v1 graphs are upgraded on read (`upgradeGraphSchema`); nothing is migrated
 * in the database, so pinned v1 versions keep compiling.
 */
export const FLOW_GRAPH_SCHEMA_VERSION = 2;

export type GraphPosition = { x: number; y: number };

export type GraphNode = {
  id: string;
  /** Registry key, e.g. "stage.agent". */
  type: string;
  /** Registry version the config was written against. */
  typeVersion: number;
  position: GraphPosition;
  config: Record<string, unknown>;
  /**
   * Output ports that finish the flow when left unconnected. Only needed for
   * failure/reject ports; success/approve/default ports always end the flow
   * when nothing is connected.
   */
  endPorts?: string[];
};

/** Start-form settings, collected when someone starts the flow. */
export type FlowInputsConfig = {
  briefLabel: string;
  briefPlaceholder: string;
  collectRepo: boolean;
};

export type GraphEdge = {
  id: string;
  source: string;
  sourcePort: string;
  target: string;
  targetPort: string;
};

export type FlowGraph = {
  schemaVersion: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
  /** First step's node id. When unset, the only step with no incoming edges. */
  entry?: string;
  /** Start-form settings; defaults apply when unset. */
  inputs?: FlowInputsConfig;
  /**
   * Editor-only canvas positions of trigger nodes, keyed by trigger id (or
   * `MANUAL_TRIGGER_ID`). Triggers themselves live in `flow_triggers`, not in
   * the graph; compilation and validation ignore this field.
   */
  triggerLayout?: Record<string, GraphPosition>;
};

/** `triggerLayout` key for the always-present Manual start node. */
export const MANUAL_TRIGGER_ID = "manual";

export type ConfigOption = { value: string; label: string };

type FieldBase = {
  key: string;
  label: string;
  description?: string;
  required?: boolean;
  placeholder?: string;
};

/**
 * Small, serializable config schema. The editor renders forms from it, the
 * validator checks values against it, and the AI drafter is told about it —
 * so a new node type only has to declare its fields once.
 */
export type ConfigField =
  | (FieldBase & { kind: "string" | "text"; maxLength?: number })
  | (FieldBase & { kind: "select"; options: ConfigOption[] })
  | (FieldBase & { kind: "multiselect"; options: ConfigOption[] })
  | (FieldBase & { kind: "boolean" });

export type PortSpec = {
  id: string;
  label: string;
  /** Edges only connect ports with the same data type. */
  dataType: string;
  /** Max connections on this port; undefined = unlimited. */
  max?: number;
};

export type OutputPortSpec = PortSpec & {
  /** Runtime outcome label this port routes (default | approve | reject | …). */
  outcome: string;
  /** Leaving this port unconnected is an error rather than a warning. */
  required?: boolean;
};

/**
 * Where a node sits in a flow. Only steps are offered today; "trigger" and
 * "terminal" survive for the deprecated v1 Start/Done node types.
 */
export type NodeRole = "trigger" | "step" | "terminal";

export type CompileContext = {
  node: GraphNode;
  /** Display name to use for the stage. */
  name: string;
};

export type NodeTypeSpec = {
  type: string;
  version: number;
  label: string;
  category: string;
  /** Icon key; the client maps it to an icon component. */
  icon: string;
  description: string;
  role: NodeRole;
  /** Kept so old graphs resolve; hidden from the palette and AI drafter. */
  deprecated?: boolean;
  inputs: PortSpec[];
  outputs: OutputPortSpec[];
  fields: ConfigField[];
  defaults: Record<string, unknown>;
  /** Allow edges that loop back to an earlier node (review loops). */
  allowCycles?: boolean;
  /** Upgrade a config written against an older `version`. */
  migrate?: (
    config: Record<string, unknown>,
    fromVersion: number,
  ) => Record<string, unknown>;
  /** Step nodes: the runtime stage this node executes as. */
  toStage?: (ctx: CompileContext) => FlowStage;
};

/** Outcomes that finish the flow when their port is left unconnected. */
export const AUTO_END_OUTCOMES: readonly string[] = ["default", "success", "approve"];

export type ValidationSeverity = "error" | "warning";

export type ValidationCode =
  | "unknown_type"
  | "newer_version"
  | "missing_value"
  | "invalid_value"
  | "bad_edge"
  | "port_limit"
  | "type_mismatch"
  | "entry"
  | "cycle"
  | "unreachable"
  | "unconnected_output"
  | "empty";

export type ValidationIssue = {
  severity: ValidationSeverity;
  code: ValidationCode;
  message: string;
  nodeId?: string;
  edgeId?: string;
  /** Config field key, for inline form errors. */
  field?: string;
};
