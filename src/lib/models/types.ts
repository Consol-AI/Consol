/** Provider-neutral text model used by Forge chat and agent stages. */

export type ModelEffort = "low" | "medium" | "high";

export type ModelWorkspace = {
  /** Absolute path of the checkout; becomes the model's working directory. */
  dir: string;
  /** Human label, e.g. "owner/repo @ main". */
  label: string;
};

export type ChatTurn = { role: "user" | "assistant"; content: string };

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
     * that can run file tools (claude-cli) use it; the rest ignore it.
     */
    workspace?: ModelWorkspace;
  }): Promise<string>;
  stream(input: {
    system: string;
    messages: ChatTurn[];
    effort?: ModelEffort;
  }): AsyncIterable<string>;
}
