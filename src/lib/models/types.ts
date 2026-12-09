/** Provider-neutral text model used by Forge chat and agent stages. */

export type ModelEffort = "low" | "medium" | "high";

export type ModelWorkspace = {
  /** Absolute path of the checkout; becomes the model's working directory. */
  dir: string;
  /** Human label, e.g. "owner/repo @ main". */
  label: string;
};

export type ChatTurn = { role: "user" | "assistant"; content: string };

/**
 * Token usage for one model call. Counts the provider didn't report are
 * `null` ("unknown"), never 0.
 */
export type ModelUsage = {
  /** Ref of the model that actually answered (e.g. gateway:anthropic/…). */
  modelRef: string;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
  /** Cost the provider reported, if any. */
  costUsd: number | null;
  costSource: "provider" | "unknown";
  durationMs: number;
};

export interface TextModel {
  /** Model ref "gateway:<provider/model>". */
  ref: string;
  generate(input: {
    system: string;
    prompt: string;
    effort?: ModelEffort;
    /** Cancels the call (e.g. the flow was stopped). */
    abortSignal?: AbortSignal;
    /**
     * A checked-out repo the model may read. Ignored by Gateway text models;
     * coding builds use the Consol harness + sandbox instead.
     */
    workspace?: ModelWorkspace;
    /** Called once with the call's token usage when the call succeeds. */
    onUsage?: (usage: ModelUsage) => void;
  }): Promise<string>;
  stream(input: {
    system: string;
    messages: ChatTurn[];
    effort?: ModelEffort;
  }): AsyncIterable<string>;
}
