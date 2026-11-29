import type { FlowInputField, FlowStage } from "@/lib/flows/types";

/**
 * User-editable flows are stored as a graph of typed nodes. The graph is our
 * own JSON (not React Flow state) and compiles to the stage/transition
 * `FlowDefinition` the runtime already executes.
 */
export const FLOW_GRAPH_SCHEMA_VERSION = 1;

export type GraphPosition = { x: number; y: number };

export type GraphNode = {
  id: string;
  /** Registry key, e.g. "stage.agent". */
  type: string;
  /** Registry version the config was written against. */
  typeVersion: number;
  position: GraphPosition;
  config: Record<string, unknown>;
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
};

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

/** Where a node sits in a flow: one trigger, any steps, terminal ends. */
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
  /** Trigger nodes: the start-form inputs collected when work starts. */
  toInputs?: (ctx: CompileContext) => FlowInputField[];
};

export type ValidationSeverity = "error" | "warning";

export type ValidationCode =
  | "unknown_type"
  | "newer_version"
  | "missing_value"
  | "invalid_value"
  | "bad_edge"
  | "port_limit"
  | "type_mismatch"
  | "trigger_count"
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
