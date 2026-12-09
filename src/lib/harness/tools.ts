import { tool } from "ai";
import { z } from "zod";
import type { SandboxSession } from "@/lib/sandbox/types";

const MAX_OUTPUT = 80_000;

function clip(text: string): string {
  if (text.length <= MAX_OUTPUT) return text;
  return `${text.slice(0, MAX_OUTPUT)}\n\n…[truncated ${text.length - MAX_OUTPUT} chars]`;
}

function joinOut(result: { exitCode: number; stdout: string; stderr: string }): string {
  const parts = [
    result.stdout.trim(),
    result.stderr.trim() ? `stderr:\n${result.stderr.trim()}` : "",
    `exit ${result.exitCode}`,
  ].filter(Boolean);
  return clip(parts.join("\n\n"));
}

/**
 * Coding tools that execute inside a Consol sandbox session.
 * The model loop stays in the orchestrator; only side effects hit the VM.
 */
export function buildSandboxTools(sandbox: SandboxSession, cwd: string) {
  return {
    bash: tool({
      description:
        "Run a shell command in the sandbox working directory. Prefer simple commands; avoid interactive prompts.",
      inputSchema: z.object({
        command: z.string().describe("Shell command to run"),
      }),
      execute: async ({ command }) => {
        const result = await sandbox.exec("bash", ["-lc", command], {
          cwd,
          timeoutMs: 10 * 60 * 1000,
        });
        return joinOut(result);
      },
    }),
    read_file: tool({
      description: "Read a UTF-8 text file from the sandbox.",
      inputSchema: z.object({
        path: z.string().describe("Absolute or repo-relative path"),
      }),
      execute: async ({ path }) => {
        const resolved = path.startsWith("/") ? path : `${cwd}/${path}`;
        const buf = await sandbox.readFile(resolved);
        if (!buf) return `File not found: ${resolved}`;
        return clip(buf.toString("utf8"));
      },
    }),
    write_file: tool({
      description: "Write a UTF-8 text file in the sandbox (creates/overwrites).",
      inputSchema: z.object({
        path: z.string().describe("Absolute or repo-relative path"),
        content: z.string().describe("Full file contents"),
      }),
      execute: async ({ path, content }) => {
        const resolved = path.startsWith("/") ? path : `${cwd}/${path}`;
        await sandbox.writeFiles([{ path: resolved, content }]);
        return `Wrote ${resolved} (${content.length} bytes)`;
      },
    }),
    glob: tool({
      description: "List files matching a glob under the repo (via find).",
      inputSchema: z.object({
        pattern: z.string().describe("Glob pattern, e.g. **/*.ts"),
      }),
      execute: async ({ pattern }) => {
        const result = await sandbox.exec(
          "bash",
          ["-lc", `find . -path './.git' -prune -o -name ${JSON.stringify(pattern.replace(/\*\*\//g, ""))} -print 2>/dev/null | head -n 200`],
          { cwd, timeoutMs: 60_000 },
        );
        // Prefer a simpler find -name for basename patterns; also try rg --files
        if (!result.stdout.trim()) {
          const alt = await sandbox.exec(
            "bash",
            [
              "-lc",
              `python3 - <<'PY'
import os, fnmatch
pat = ${JSON.stringify(pattern)}
root = "."
out = []
for dirpath, dirnames, filenames in os.walk(root):
    if ".git" in dirnames:
        dirnames.remove(".git")
    for name in filenames:
        rel = os.path.relpath(os.path.join(dirpath, name), root)
        if fnmatch.fnmatch(rel, pat) or fnmatch.fnmatch(name, pat):
            out.append(rel)
            if len(out) >= 200:
                print("\\n".join(out)); raise SystemExit
print("\\n".join(out))
PY`,
            ],
            { cwd, timeoutMs: 60_000 },
          );
          return clip(alt.stdout.trim() || "(no matches)");
        }
        return clip(result.stdout.trim());
      },
    }),
    grep: tool({
      description: "Search file contents with ripgrep or grep.",
      inputSchema: z.object({
        pattern: z.string(),
        path: z.string().optional().describe("Optional subdirectory or file"),
      }),
      execute: async ({ pattern, path }) => {
        const target = path?.trim() || ".";
        const result = await sandbox.exec(
          "bash",
          [
            "-lc",
            `command -v rg >/dev/null && rg -n --hidden --glob '!.git' ${JSON.stringify(pattern)} ${JSON.stringify(target)} | head -n 200 || grep -RIn ${JSON.stringify(pattern)} ${JSON.stringify(target)} 2>/dev/null | head -n 200`,
          ],
          { cwd, timeoutMs: 60_000 },
        );
        return clip(result.stdout.trim() || "(no matches)");
      },
    }),
  };
}

export type SandboxToolSet = ReturnType<typeof buildSandboxTools>;
