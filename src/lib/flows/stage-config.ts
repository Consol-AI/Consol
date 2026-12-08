export function parseStageConfig(
  raw: Record<string, unknown> | string | null | undefined,
): Record<string, unknown> {
  if (!raw) return {};
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return raw;
}

/** True when a human stage is framed as an AI meeting (present + feedback). */
export function isMeetingStage(stage: {
  stage_type?: string;
  type?: string;
  config?: Record<string, unknown> | string | null;
  kind?: string;
}): boolean {
  if (stage.kind === "meeting") return true;
  const type = stage.stage_type ?? stage.type;
  if (type !== "human") return false;
  return parseStageConfig(stage.config).kind === "meeting";
}

/**
 * Agent, script, and HTTP stages normally start as soon as a work item
 * arrives. An optional stage waits until someone runs it or skips it.
 */
export function runsWhenEntered(stage: {
  stage_type: string;
  config?: Record<string, unknown> | string | null;
}): boolean {
  if (parseStageConfig(stage.config).optional === true) return false;
  return (
    stage.stage_type === "agent" ||
    stage.stage_type === "script" ||
    stage.stage_type === "http"
  );
}
