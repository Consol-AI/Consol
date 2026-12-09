import type { ConnectorKey } from "@/lib/integrations/catalog";
import { listWorkspaceConnectors } from "@/lib/workspace/connectors";
import type {
  PersonaReadiness,
  PersonaRequirement,
  RequirementCheck,
  WorkspacePersona,
} from "./types";

function actionFor(
  requirement: PersonaRequirement,
): Pick<RequirementCheck, "actionHref" | "actionLabel"> {
  if (requirement.kind === "connector" && requirement.connectorKey) {
    return {
      actionHref: `/app/connectors/${requirement.connectorKey}`,
      actionLabel: "Connect / attach",
    };
  }
  if (requirement.kind === "knowledge") {
    return { actionHref: "/app/knowledge/new", actionLabel: "Add knowledge" };
  }
  if (requirement.kind === "context") {
    return {
      actionHref: "/app/knowledge/new",
      actionLabel: "Capture context",
    };
  }
  return {};
}

/**
 * Evaluate a persona's requirements against the project's attached connectors.
 * Context / knowledge / human_gate / runtime soft-checks are informational
 * unless marked hard (then they must be acknowledged via task brief later).
 */
export async function checkPersonaReadiness(
  persona: WorkspacePersona,
  opts?: {
    /** Connector keys already attached to the project. */
    attachedConnectors?: ConnectorKey[];
    /** When true, treat hard context/knowledge as met (caller supplied brief). */
    contextSatisfied?: boolean;
  },
): Promise<PersonaReadiness> {
  const attached = new Set(
    opts?.attachedConnectors ??
      (await listWorkspaceConnectors(persona.workspaceId)).map((c) => c.key),
  );

  const checks: RequirementCheck[] = persona.requirements.map((requirement) => {
    let met = false;
    if (requirement.kind === "connector" && requirement.connectorKey) {
      met = attached.has(requirement.connectorKey);
    } else if (
      requirement.kind === "context" ||
      requirement.kind === "knowledge"
    ) {
      met = Boolean(opts?.contextSatisfied);
    } else if (requirement.kind === "human_gate") {
      // Policy the persona enforces in-prompt; shown but not a project blocker.
      met = true;
    } else if (requirement.kind === "runtime") {
      // Not yet declared per project — surface as unmet soft guidance.
      met = false;
    }

    return {
      requirement,
      met,
      ...actionFor(requirement),
    };
  });

  const hardUnmet = checks.filter(
    (c) => !c.met && c.requirement.severity === "hard",
  );
  const softUnmet = checks.filter(
    (c) => !c.met && c.requirement.severity === "soft",
  );

  return {
    persona,
    checks,
    hardUnmet,
    softUnmet,
    ready: hardUnmet.length === 0,
  };
}
