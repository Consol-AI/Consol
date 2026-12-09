import {
  spawn,
  type ChildProcessWithoutNullStreams,
  type SpawnOptions,
} from "node:child_process";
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

type WhichOptions = {
  platform?: NodeJS.Platform;
  pathext?: string;
  envPath?: string;
};

export function executableCandidates(
  name: string,
  options: Pick<WhichOptions, "platform" | "pathext"> = {},
): string[] {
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

export function findOnPath(
  names: string[],
  options: WhichOptions = {},
): string | null {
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
        const candidate = join(/*turbopackIgnore: true*/ dir, file);
        if (existsSync(/*turbopackIgnore: true*/ candidate)) return candidate;
      }
    }
  }
  return null;
}

/** Quote one argument for `cmd.exe /c`. */
export function quoteCmdArg(arg: string): string {
  if (arg.length === 0) return '""';
  if (!/[\t "|&<>^%!]/.test(arg)) return arg;
  return `"${arg.replace(/"/g, '""')}"`;
}

export function commandLine(args: readonly string[]): string {
  return args.map(quoteCmdArg).join(" ");
}

/**
 * What `spawnExecutable` runs. `.exe` is direct. `.cmd` / `.bat` go through
 * `cmd.exe`. `windowsHide` defaults to true so no console window opens on
 * Windows, even when the parent process has no console of its own.
 *
 * Generic executable resolution for local CLI probes.
 */
export function spawnTarget(
  bin: string,
  args: readonly string[],
  options: SpawnOptions,
  platform: NodeJS.Platform = process.platform,
): { file: string; args: string[]; options: SpawnOptions } {
  const base: SpawnOptions = { windowsHide: true, ...options };
  if (platform === "win32" && BATCH.test(bin)) {
    return {
      file: process.env.ComSpec || "cmd.exe",
      args: ["/d", "/s", "/c", commandLine([bin, ...args])],
      options: { ...base, windowsVerbatimArguments: true },
    };
  }
  return { file: bin, args: [...args], options: base };
}

/**
 * Spawn `bin` with piped stdio and no console window. Callers pass
 * `stdio: ["pipe", "pipe", "pipe"]`.
 */
export function spawnExecutable(
  bin: string,
  args: readonly string[],
  options: SpawnOptions,
): ChildProcessWithoutNullStreams {
  const target = spawnTarget(bin, args, options);
  // Dynamic bin paths would otherwise make Turbopack/Vercel trace the whole repo.
  return spawn(
    /*turbopackIgnore: true*/ target.file,
    target.args,
    target.options,
  ) as ChildProcessWithoutNullStreams;
}

/**
 * `execFile` target. Batch files are run via `cmd.exe`. Spread the result's
 * `windowsVerbatimArguments` and `windowsHide` into the `execFile` options.
 */
export function execTarget(
  bin: string,
  args: readonly string[],
  platform: NodeJS.Platform = process.platform,
): {
  file: string;
  args: string[];
  windowsVerbatimArguments: boolean;
  windowsHide: true;
} {
  if (platform === "win32" && BATCH.test(bin)) {
    return {
      file: process.env.ComSpec || "cmd.exe",
      args: ["/d", "/s", "/c", commandLine([bin, ...args])],
      windowsVerbatimArguments: true,
      windowsHide: true,
    };
  }
  return {
    file: bin,
    args: [...args],
    windowsVerbatimArguments: false,
    windowsHide: true,
  };
}
