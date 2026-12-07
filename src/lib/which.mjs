import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

/**
 * PATH lookup that follows Windows PATHEXT.
 *
 * `existsSync(path.join(dir, "claude"))` misses `claude.exe` and `claude.cmd`.
 * Shells append PATHEXT; this does the same, in PATHEXT order, so `.exe` is
 * chosen before a `.cmd` shim and can be spawned without a shell.
 */

const BATCH = /\.(bat|cmd)$/i;
const DEFAULT_PATHEXT = ".COM;.EXE;.BAT;.CMD";

/**
 * @param {string} name
 * @param {{ platform?: NodeJS.Platform, pathext?: string }} [options]
 * @returns {string[]}
 */
export function executableCandidates(name, options = {}) {
  const platform = options.platform ?? process.platform;
  const ext =
    platform === "win32" ? path.win32.extname(name) : path.posix.extname(name);
  if (platform !== "win32" || ext) return [name];
  const raw =
    (options.pathext ?? process.env.PATHEXT ?? "").trim() || DEFAULT_PATHEXT;
  return raw
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => (part.startsWith(".") ? part : `.${part}`))
    .map((suffix) => name + suffix);
}

/**
 * @param {string[]} names
 * @param {{ envPath?: string, pathext?: string, platform?: NodeJS.Platform }} [options]
 * @returns {string | null}
 */
export function findOnPath(names, options = {}) {
  const platform = options.platform ?? process.platform;
  const envPath = options.envPath ?? process.env.PATH ?? "";
  const delimiter = platform === "win32" ? ";" : ":";
  const join = platform === "win32" ? path.win32.join : path.posix.join;
  for (const dir of envPath.split(delimiter)) {
    if (!dir) continue;
    for (const name of names) {
      for (const file of executableCandidates(name, {
        platform,
        pathext: options.pathext,
      })) {
        const candidate = join(dir, file);
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  return null;
}

/**
 * Quote one argument for `cmd.exe /c`.
 * @param {string} arg
 */
export function quoteCmdArg(arg) {
  if (arg.length === 0) return '""';
  if (!/[\t "|&<>^%!]/.test(arg)) return arg;
  return `"${arg.replace(/"/g, '""')}"`;
}

/**
 * @param {readonly string[]} args
 */
export function commandLine(args) {
  return args.map(quoteCmdArg).join(" ");
}

/**
 * Spawn `bin` with `args`. `.exe` is spawned directly. `.cmd` / `.bat` go
 * through `cmd.exe /d /s /c`, which is what Node requires on Windows.
 * stdin, stdout and stderr are always piped, so the streams are never null.
 * @param {string} bin
 * @param {readonly string[]} args
 * @param {import("node:child_process").SpawnOptionsWithoutStdio & { stdio?: "pipe" | ["pipe", "pipe", "pipe"] }} options
 * @returns {import("node:child_process").ChildProcessWithoutNullStreams}
 */
export function spawnExecutable(bin, args, options) {
  if (process.platform === "win32" && BATCH.test(bin)) {
    return spawn(
      process.env.ComSpec || "cmd.exe",
      ["/d", "/s", "/c", commandLine([bin, ...args])],
      { ...options, windowsVerbatimArguments: true },
    );
  }
  return spawn(bin, args, options);
}

/**
 * `execFile` target. Batch files are run via `cmd.exe` for the same reason.
 * @param {string} bin
 * @param {readonly string[]} args
 * @returns {{ file: string, args: string[], windowsVerbatimArguments: boolean }}
 */
export function execTarget(bin, args) {
  if (process.platform === "win32" && BATCH.test(bin)) {
    return {
      file: process.env.ComSpec || "cmd.exe",
      args: ["/d", "/s", "/c", commandLine([bin, ...args])],
      windowsVerbatimArguments: true,
    };
  }
  return { file: bin, args: [...args], windowsVerbatimArguments: false };
}
