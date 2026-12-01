import type { AgentToolName } from "@/lib/agents/types";
import type { FlowInputField } from "@/lib/flows/types";
import type {
  CompileContext,
  ConfigOption,
  NodeTypeSpec,
} from "@/lib/flows/graph/types";

export type NodeRegistry = {
  get(type: string): NodeTypeSpec | undefined;
  list(): NodeTypeSpec[];
};

export function createNodeRegistry(specs: NodeTypeSpec[]): NodeRegistry {
  const byType = new Map<string, NodeTypeSpec>();
  for (const spec of specs) {
    if (byType.has(spec.type)) {
      throw new Error(`Duplicate node type: ${spec.type}`);
    }
    byType.set(spec.type, spec);
  }
  return {
    get: (type) => byType.get(type),
    list: () => [...byType.values()],
  };
}

/** Every step passes work items along this port type. */
export const WORK_PORT = "work";

const AGENT_OPTIONS: ConfigOption[] = [
  { value: "forge", label: "Forge (coordinator)" },
  { value: "scout", label: "Scout (research)" },
  { value: "craft", label: "Craft (implementation)" },
];

const TOOL_OPTIONS: { value: AgentToolName; label: string }[] = [
  { value: "read_work_item", label: "Read work item" },
  { value: "update_brief", label: "Update brief" },
  { value: "list_stages", label: "List stages" },
  { value: "search_context", label: "Search context" },
];

const SCRIPT_OPTIONS: ConfigOption[] = [
  { value: "coding-agent", label: "Run coding agent (build)" },
  { value: "open-pr", label: "Open pull request" },
  { value: "validate-pr-checks", label: "Validate PR checks" },
  { value: "merge-pr", label: "Merge pull request" },
  { value: "verify-delivery", label: "Verify delivery" },
  { value: "validate-evidence", label: "Validate evidence" },
];

const CODING_AGENT_OPTIONS: ConfigOption[] = [
  { value: "auto", label: "Auto" },
  { value: "cursor", label: "Cursor" },
  { value: "sandbox", label: "Sandbox" },
  { value: "claude-code", label: "Claude Code (host)" },
];

function text(config: Record<string, unknown>, key: string): string {
  const value = config[key];
  return typeof value === "string" ? value.trim() : "";
}

function list(config: Record<string, unknown>, key: string): string[] {
  const value = config[key];
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

const NAME_FIELD = {
  key: "name",
  label: "Stage name",
  kind: "string",
  required: true,
  maxLength: 60,
} as const;

const DESCRIPTION_FIELD = {
  key: "description",
  label: "Description",
  kind: "text",
  placeholder: "What happens in this step",
} as const;

const inPort = { id: "in", label: "In", dataType: WORK_PORT };

export const startNode: NodeTypeSpec = {
  type: "flow.start",
  version: 1,
  label: "Start",
  category: "Flow",
  icon: "play",
  description:
    "Where work enters the flow. Collects a title and brief (and optionally a repository) when someone starts it from Work.",
  role: "trigger",
  inputs: [],
  outputs: [
    {
      id: "next",
      label: "Start",
      dataType: WORK_PORT,
      outcome: "default",
      max: 1,
      required: true,
    },
  ],
  fields: [
    {
      key: "briefLabel",
      label: "Brief field label",
      kind: "string",
      required: true,
      maxLength: 40,
    },
    {
      key: "briefPlaceholder",
      label: "Brief placeholder",
      kind: "string",
      maxLength: 120,
    },
    { key: "collectRepo", label: "Ask for a repository", kind: "boolean" },
  ],
  defaults: {
    briefLabel: "Brief",
    briefPlaceholder: "Context, constraints, and desired outcome",
    collectRepo: false,
  },
  toInputs: ({ node }: CompileContext): FlowInputField[] => {
    const inputs: FlowInputField[] = [
      {
        key: "title",
        label: "Title",
        type: "string",
        required: true,
        placeholder: "What should this flow deliver?",
      },
      {
        key: "brief",
        label: text(node.config, "briefLabel") || "Brief",
        type: "text",
        required: true,
        placeholder: text(node.config, "briefPlaceholder") || undefined,
      },
    ];
    if (node.config.collectRepo === true) {
      inputs.push({
        key: "repo",
        label: "Repository",
        type: "string",
        required: false,
        placeholder: "owner/repo",
      });
    }
    return inputs;
  },
};

export const agentNode: NodeTypeSpec = {
  type: "stage.agent",
  version: 1,
  label: "Agent",
  category: "Steps",
  icon: "bot",
  description:
    "An AI teammate drafts or reviews the work item using a role prompt, then hands off.",
  role: "step",
  inputs: [inPort],
  outputs: [
    {
      id: "done",
      label: "Done",
      dataType: WORK_PORT,
      outcome: "default",
      max: 1,
    },
  ],
  fields: [
    NAME_FIELD,
    DESCRIPTION_FIELD,
    {
      key: "agentKey",
      label: "Agent",
      kind: "select",
      required: true,
      options: AGENT_OPTIONS,
    },
    {
      key: "rolePrompt",
      label: "Role prompt",
      kind: "text",
      required: true,
      placeholder: "You are the … agent. Produce …",
      maxLength: 4000,
    },
    {
      key: "allowedTools",
      label: "Tools",
      kind: "multiselect",
      options: TOOL_OPTIONS,
    },
    {
      key: "model",
      label: "Model override",
      kind: "string",
      placeholder: "provider:model — blank uses the workspace default",
    },
  ],
  defaults: {
    name: "Agent step",
    description: "",
    agentKey: "forge",
    rolePrompt: "",
    allowedTools: ["read_work_item", "update_brief", "list_stages"],
    model: "",
  },
  toStage: ({ node, name }) => ({
    id: node.id,
    type: "agent",
    name,
    description: text(node.config, "description") || undefined,
    agentKey: text(node.config, "agentKey") || "forge",
    rolePrompt: text(node.config, "rolePrompt"),
    allowedTools: list(node.config, "allowedTools") as AgentToolName[],
    model: text(node.config, "model") || undefined,
  }),
};

export const humanNode: NodeTypeSpec = {
  type: "stage.human",
  version: 1,
  label: "Human gate",
  category: "Steps",
  icon: "shield-check",
  description:
    "A person approves or rejects before work continues. Reject can loop back to an earlier step.",
  role: "step",
  allowCycles: true,
  inputs: [inPort],
  outputs: [
    {
      id: "approve",
      label: "Approve",
      dataType: WORK_PORT,
      outcome: "approve",
      max: 1,
      required: true,
    },
    {
      id: "reject",
      label: "Reject",
      dataType: WORK_PORT,
      outcome: "reject",
      max: 1,
    },
  ],
  fields: [
    NAME_FIELD,
    DESCRIPTION_FIELD,
    {
      key: "responsible",
      label: "Responsible",
      kind: "string",
      required: true,
      placeholder: "Who decides, e.g. Engineering lead",
    },
    {
      key: "approves",
      label: "Approves when",
      kind: "string",
      required: true,
      placeholder: "What approval means",
    },
  ],
  defaults: {
    name: "Approve",
    description: "",
    responsible: "",
    approves: "",
  },
  toStage: ({ node, name }) => ({
    id: node.id,
    type: "human",
    name,
    description: text(node.config, "description") || undefined,
    responsible: text(node.config, "responsible"),
    approves: text(node.config, "approves"),
  }),
};

export const scriptNode: NodeTypeSpec = {
  type: "stage.script",
  version: 1,
  label: "Script",
  category: "Steps",
  icon: "terminal",
  description:
    "Runs a built-in automation (coding agent build, open/merge PR, checks) and routes on success or failure.",
  role: "step",
  allowCycles: true,
  inputs: [inPort],
  outputs: [
    {
      id: "success",
      label: "Success",
      dataType: WORK_PORT,
      outcome: "success",
      max: 1,
      required: true,
    },
    {
      id: "failure",
      label: "Failure",
      dataType: WORK_PORT,
      outcome: "failure",
      max: 1,
    },
  ],
  fields: [
    NAME_FIELD,
    DESCRIPTION_FIELD,
    {
      key: "path",
      label: "Script",
      kind: "select",
      required: true,
      options: SCRIPT_OPTIONS,
    },
    {
      key: "agent",
      label: "Coding agent",
      kind: "select",
      options: CODING_AGENT_OPTIONS,
      description: "Only used by the coding agent script.",
    },
  ],
  defaults: {
    name: "Script step",
    description: "",
    path: "",
    agent: "auto",
  },
  toStage: ({ node, name }) => ({
    id: node.id,
    type: "script",
    name,
    description: text(node.config, "description") || undefined,
    path: text(node.config, "path") || undefined,
    agent: text(node.config, "agent") || undefined,
  }),
};

export const doneNode: NodeTypeSpec = {
  type: "flow.done",
  version: 1,
  label: "Done",
  category: "Flow",
  icon: "flag",
  description: "Marks the work item complete.",
  role: "terminal",
  inputs: [inPort],
  outputs: [],
  fields: [],
  defaults: {},
};

export const BUILTIN_NODE_TYPES: NodeTypeSpec[] = [
  startNode,
  agentNode,
  humanNode,
  scriptNode,
  doneNode,
];

/**
 * The node registry. Adding a node type = one entry here (plus a `toStage`
 * mapping onto a runtime stage); the editor, validator, compiler, and AI
 * drafter all read from it.
 */
export const nodeRegistry = createNodeRegistry(BUILTIN_NODE_TYPES);

/** Display name for a node: its configured name, else the type label. */
export function nodeDisplayName(
  config: Record<string, unknown>,
  spec: Pick<NodeTypeSpec, "label"> | undefined,
): string {
  const name = typeof config.name === "string" ? config.name.trim() : "";
  return name || spec?.label || "Node";
}
