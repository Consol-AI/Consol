/**
 * Thrown when flow work tries to advance an item that was stopped or deleted
 * while it ran. The worker treats it as a clean cancellation, not a failure.
 */
export class FlowStoppedError extends Error {
  constructor(message = "This flow was stopped.") {
    super(message);
    this.name = "FlowStoppedError";
  }
}

export function isFlowStoppedError(error: unknown): error is FlowStoppedError {
  return (
    error instanceof FlowStoppedError ||
    (error instanceof Error && error.name === "FlowStoppedError")
  );
}

/**
 * Thrown when an automated stage failed and retrying it automatically would
 * loop (a stage that sends failures back to itself, or a rework cycle that
 * hit its cap). The stage's own failure is already recorded; the worker
 * fails the job so the item shows under "Failed" until someone retries it.
 */
export class StageHaltedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StageHaltedError";
  }
}

export function isStageHaltedError(error: unknown): error is StageHaltedError {
  return (
    error instanceof StageHaltedError ||
    (error instanceof Error && error.name === "StageHaltedError")
  );
}

/** True for items that must not start or advance any more work. */
export function isStoppedStatus(status: string): boolean {
  return status === "stopped";
}
