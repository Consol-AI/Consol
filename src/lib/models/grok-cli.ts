import { randomUUID } from "node:crypto";
import { existsSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { findOnPath, spawnExecutable } from "@/lib/which";
import type {
  ChatTurn,
  ModelEffort,
  ModelWorkspace,
  TextModel,
} from "@/lib/models/types";
import { grokCliUsage } from "@/lib/models/usage";

/**
 * Grok via the local Grok Build CLI (`grok -p`), using whatever login the CLI
 * already has (browser/device OAuth in ~/.grok/auth.json, or XAI_API_KEY).
 * Tools are disabled for plain chat; with a `workspace`, read-only file tools
 * are enabled.
 */

const READ_ONLY_TOOLS = "read_file,grep,list_dir";

function workspaceSystemNote(workspace: ModelWorkspace): string {
  return [
    `The repository ${workspace.label} is checked out in your current working directory.`,
    "Use read_file, grep and list_dir to inspect the code relevant to this task, and ground your answer in what you find (cite file paths).",
    "Access is read-only: do not try to edit files or run commands.",
  ].join(" ");
}

export type GrokCliEnv = {
  CONSOL_GROK_BIN?: string;
  GROK_HOME?: string;
  PATH?: string;
};

function readGrokEnv(env?: GrokCliEnv): GrokCliEnv {
  return {
    CONSOL_GROK_BIN: env?.CONSOL_GROK_BIN ?? process.env.CONSOL_GROK_BIN,
    GROK_HOME: env?.GROK_HOME ?? process.env.GROK_HOME,
    PATH: env?.PATH ?? process.env.PATH,
  };
}

/** Config / credential directory (`GROK_HOME`, default ~/.grok). */
export function grokHomeDir(env?: GrokCliEnv): string {
  const override = readGrokEnv(env).GROK_HOME?.trim();
  if (override) return override;
  return join(homedir(), ".grok");
}

/**
 * True when `bin` is the Grok Build CLI. The installer also links `agent`,
 * which collides with Cursor's CLI name.
 */
export function isGrokCliBinary(bin: string): boolean {
  try {
    const real = realpathSync(bin);
    if (/grok/i.test(real)) return true;
    const sibling = join(dirname(bin), "grok");
    if (existsSync(sibling) && realpathSync(sibling) === real) return true;
  } catch {
    // Missing / unreadable path — treat as not Grok.
  }
  return false;
}

export function grokCliPath(env?: GrokCliEnv): string | null {
  const resolved = readGrokEnv(env);
  const explicit = resolved.CONSOL_GROK_BIN?.trim();
  if (explicit) return existsSync(explicit) ? explicit : null;
  // Prefer `grok` / `gork`. The installer also links `agent`, but that name
  // collides with the Cursor CLI — never treat it as Grok here.
  const onPath = findOnPath(["grok", "gork"], { envPath: resolved.PATH });
  if (onPath) return onPath;
  // Official installer puts binaries in $GROK_HOME/bin even before the
  // user's shell PATH is updated / the Consol process is restarted.
  for (const name of ["grok", "gork"] as const) {
    const candidate = join(grokHomeDir(resolved), "bin", name);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

export function grokCliConfigured(env?: GrokCliEnv): boolean {
  return grokCliPath(env) !== null;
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
  data?: string;
  text?: string;
  result?: string;
  message?: string;
  stopReason?: string;
};

async function* runGrok(input: {
  model?: string;
  system: string;
  prompt: string;
  effort: ModelEffort;
  signal?: AbortSignal;
  workspace?: ModelWorkspace;
  /** Receives the terminal `end` / `result` / json object for usage. */
  onResult?: (event: StreamLine) => void;
  /** Prefer streaming NDJSON (`streaming-json`) vs one final JSON object. */
  streaming: boolean;
}): AsyncGenerator<string> {
  const bin = grokCliPath();
  if (!bin) throw new Error("grok CLI not found on PATH");

  const system = input.workspace
    ? `${input.system}\n\n${workspaceSystemNote(input.workspace)}`
    : input.system;

  const args = [
    "-p",
    input.prompt,
    "--session-id",
    randomUUID(),
    "--system-prompt-override",
    system,
    "--output-format",
    input.streaming ? "streaming-json" : "json",
    "--tools",
    input.workspace ? READ_ONLY_TOOLS : "",
    "--no-memory",
    "--no-plan",
    "--no-subagents",
    "--disable-web-search",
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
  child.stdin.end();

  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });
  const exited = new Promise<number | null>((resolve) =>
    child.on("close", (code) => resolve(code)),
  );

  let streamed = false;
  let errorResult: string | null = null;
  let finalText = "";

  if (input.streaming) {
    for await (const line of createInterface({ input: child.stdout })) {
      if (!line.trim()) continue;
      let event: StreamLine;
      try {
        event = JSON.parse(line) as StreamLine;
      } catch {
        continue;
      }
      if (event.type === "text" && typeof event.data === "string") {
        streamed = true;
        yield event.data;
      } else if (event.type === "error") {
        errorResult = event.message || event.data || "error";
      } else if (event.type === "end") {
        input.onResult?.(event);
        if (event.stopReason && event.stopReason !== "end_turn") {
          // max_tokens / refusal still return whatever text we streamed.
        }
      }
    }
  } else {
    const chunks: Buffer[] = [];
    for await (const chunk of child.stdout) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const raw = Buffer.concat(chunks).toString("utf8").trim();
    if (raw) {
      try {
        const event = JSON.parse(raw) as StreamLine & {
          is_error?: boolean;
          result?: string;
          text?: string;
        };
        input.onResult?.(event);
        if (event.type === "error" || event.is_error) {
          errorResult =
            event.message || event.result || event.subtype || "error";
        } else {
          finalText = (event.text || event.result || "").trim();
          if (finalText) {
            streamed = true;
            yield finalText;
          }
        }
      } catch {
        // Fall through to exit-code handling below.
        if (raw) {
          streamed = true;
          yield raw;
        }
      }
    }
  }

  const code = await exited;
  if (errorResult) throw new Error(`grok CLI: ${errorResult}`);
  if (code !== 0 && !streamed) {
    throw new Error(
      `grok CLI exited with ${code}: ${stderr.trim().slice(0, 300)}`,
    );
  }
}

export function grokCliModel(model?: string): TextModel {
  return {
    ref: `grok-cli:${model ?? "default"}`,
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
      for await (const chunk of runGrok({
        model,
        system,
        prompt,
        effort,
        signal: abortSignal,
        workspace,
        streaming: false,
        onResult: (event) => {
          resultEvent = event;
        },
      })) {
        text += chunk;
      }
      onUsage?.(
        grokCliUsage(
          `grok-cli:${model ?? "default"}`,
          resultEvent,
          Date.now() - started,
        ),
      );
      return text.trim();
    },
    stream({ system, messages, effort = "low" }) {
      return runGrok({
        model,
        system,
        prompt: renderTranscript(messages),
        effort,
        streaming: true,
      });
    },
  };
}
