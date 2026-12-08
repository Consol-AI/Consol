import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { createInterface } from "node:readline";
import { findOnPath, spawnExecutable } from "@/lib/which";
import type {
  ChatTurn,
  ModelEffort,
  ModelWorkspace,
  TextModel,
} from "@/lib/models/types";
import { claudeCliUsage } from "@/lib/models/usage";

/**
 * Claude via the local Claude Code CLI (`claude -p`), using whatever login the
 * CLI already has — no API key needed. Tools are disabled, so this is a plain
 * text model — unless a `workspace` is given, which runs it inside that
 * checkout with read-only file tools (Read, Glob, Grep).
 */

const READ_ONLY_TOOLS = "Read,Glob,Grep";

function workspaceSystemNote(workspace: ModelWorkspace): string {
  return [
    `The repository ${workspace.label} is checked out in your current working directory.`,
    "Use Read, Glob and Grep to inspect the code relevant to this task, and ground your answer in what you find (cite file paths).",
    "Access is read-only: do not try to edit files or run commands.",
  ].join(" ");
}

export function claudeCliPath(): string | null {
  const explicit = process.env.CONSOL_CLAUDE_BIN?.trim();
  if (explicit) return existsSync(explicit) ? explicit : null;
  return findOnPath(["claude"]);
}

export function claudeCliConfigured(): boolean {
  return claudeCliPath() !== null;
}

function renderTranscript(messages: ChatTurn[]): string {
  if (messages.length === 1) return messages[0].content;
  return messages
    .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.content}`)
    .join("\n\n");
}

type StreamLine = {
  type?: string;
  subtype?: string;
  is_error?: boolean;
  result?: string;
  event?: { type?: string; delta?: { type?: string; text?: string } };
};

async function* runClaude(input: {
  model?: string;
  system: string;
  prompt: string;
  effort: ModelEffort;
  signal?: AbortSignal;
  workspace?: ModelWorkspace;
  /** Receives the raw `result` event (usage, cost, duration). */
  onResult?: (event: StreamLine) => void;
}): AsyncGenerator<string> {
  const bin = claudeCliPath();
  if (!bin) throw new Error("claude CLI not found on PATH");

  const args = [
    "-p",
    "--tools",
    input.workspace ? READ_ONLY_TOOLS : "",
    ...(input.workspace ? ["--allowedTools", READ_ONLY_TOOLS] : []),
    "--system-prompt",
    input.workspace
      ? `${input.system}\n\n${workspaceSystemNote(input.workspace)}`
      : input.system,
    "--output-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
    "--no-session-persistence",
    // Don't pick up project/user settings or CLAUDE.md from wherever we run.
    "--setting-sources",
    "",
    "--effort",
    input.effort,
  ];
  if (input.model) args.push("--model", input.model);

  const child = spawnExecutable(bin, args, {
    cwd: input.workspace?.dir ?? tmpdir(),
    stdio: ["pipe", "pipe", "pipe"],
    env: process.env,
    signal: input.signal,
  });
  child.stdin.end(input.prompt);

  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  const exited = new Promise<number | null>((resolve) =>
    child.on("close", (code) => resolve(code)),
  );

  let streamed = false;
  let errorResult: string | null = null;
  for await (const line of createInterface({ input: child.stdout })) {
    if (!line.trim()) continue;
    let event: StreamLine;
    try {
      event = JSON.parse(line) as StreamLine;
    } catch {
      continue;
    }
    // With tools, deltas include narration between tool calls ("Let me look
    // at…"); only the final result is the answer.
    if (
      !input.workspace &&
      event.type === "stream_event" &&
      event.event?.type === "content_block_delta" &&
      event.event.delta?.type === "text_delta" &&
      event.event.delta.text
    ) {
      streamed = true;
      yield event.event.delta.text;
    } else if (event.type === "result") {
      input.onResult?.(event);
      if (event.is_error) errorResult = event.result || event.subtype || "error";
      else if (!streamed && event.result) yield event.result;
    }
  }

  const code = await exited;
  if (errorResult) throw new Error(`claude CLI: ${errorResult}`);
  if (code !== 0 && !streamed) {
    throw new Error(
      `claude CLI exited with ${code}: ${stderr.trim().slice(0, 300)}`,
    );
  }
}

export function claudeCliModel(model?: string): TextModel {
  return {
    ref: `claude-cli:${model ?? "default"}`,
    async generate({
      system,
      prompt,
      effort = "high",
      abortSignal,
      workspace,
      onUsage,
    }) {
      const started = Date.now();
      let resultEvent: StreamLine | null = null;
      let text = "";
      for await (const chunk of runClaude({
        model,
        system,
        prompt,
        effort,
        signal: abortSignal,
        workspace,
        onResult: (event) => {
          resultEvent = event;
        },
      })) {
        text += chunk;
      }
      onUsage?.(
        claudeCliUsage(
          `claude-cli:${model ?? "default"}`,
          resultEvent,
          Date.now() - started,
        ),
      );
      return text.trim();
    },
    stream({ system, messages, effort = "low" }) {
      return runClaude({
        model,
        system,
        prompt: renderTranscript(messages),
        effort,
      });
    },
  };
}
