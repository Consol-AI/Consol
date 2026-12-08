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
  /** Ref of the model that actually answered (the fallback, after failover). */
  modelRef: string;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
  /** Cost the provider reported, if any (Claude CLI). */
  costUsd: number | null;
  costSource: "provider" | "unknown";
  durationMs: number;
};

export interface TextModel {
  /** Model ref "<provider>:<model>", e.g. "anthropic:claude-opus-5-5". */
  ref: string;
  generate(input: {
    system: string;
    prompt: string;
    effort?: ModelEffort;
    /** Cancels the call (e.g. the flow was stopped). */
    abortSignal?: AbortSignal;
    /**
     * A checked-out repo the model may read (Read/Glob/Grep). Only providers
     * that can run file tools (claude-cli, grok-cli) use it; the rest ignore it.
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
