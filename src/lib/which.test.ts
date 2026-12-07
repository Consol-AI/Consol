import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { commandLine, executableCandidates, findOnPath } from "@/lib/which";

describe("executableCandidates", () => {
  it("appends PATHEXT on Windows when the name has no extension", () => {
    assert.deepEqual(
      executableCandidates("claude", {
        platform: "win32",
        pathext: ".COM;.EXE;.BAT;.CMD",
      }),
      ["claude.COM", "claude.EXE", "claude.BAT", "claude.CMD"],
    );
  });

  it("keeps a name that already has an extension", () => {
    assert.deepEqual(
      executableCandidates("claude.exe", {
        platform: "win32",
        pathext: ".CMD",
      }),
      ["claude.exe"],
    );
  });

  it("does not append extensions on posix", () => {
    assert.deepEqual(
      executableCandidates("claude", {
        platform: "linux",
        pathext: ".EXE",
      }),
      ["claude"],
    );
  });
});

describe("commandLine", () => {
  it("quotes arguments that contain spaces", () => {
    assert.equal(
      commandLine(["C:\\Program Files\\claude.cmd", "auth", "status"]),
      '"C:\\Program Files\\claude.cmd" auth status',
    );
  });
});

describe("findOnPath", () => {
  it("resolves claude.exe on Windows", async () => {
    if (process.platform !== "win32") return;
    const dir = await mkdtemp(path.join(tmpdir(), "consol-which-"));
    try {
      await writeFile(path.join(dir, "claude.exe"), "");
      const found = findOnPath(["claude"], {
        envPath: dir,
        pathext: ".COM;.EXE;.BAT;.CMD",
        platform: "win32",
      });
      assert.equal(
        found?.toLowerCase(),
        path.join(dir, "claude.exe").toLowerCase(),
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("prefers .exe over a later .cmd shim", async () => {
    if (process.platform !== "win32") return;
    const dir = await mkdtemp(path.join(tmpdir(), "consol-which-"));
    try {
      await writeFile(path.join(dir, "claude.exe"), "");
      await writeFile(path.join(dir, "claude.cmd"), "");
      const found = findOnPath(["claude"], {
        envPath: dir,
        pathext: ".EXE;.CMD",
        platform: "win32",
      });
      assert.equal(
        found?.toLowerCase(),
        path.join(dir, "claude.exe").toLowerCase(),
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("resolves an extensionless binary on posix", async () => {
    if (process.platform === "win32") return;
    const dir = await mkdtemp(path.join(tmpdir(), "consol-which-"));
    try {
      await writeFile(path.join(dir, "claude"), "");
      const found = findOnPath(["claude"], {
        envPath: dir,
        platform: "linux",
      });
      assert.equal(found, path.join(dir, "claude"));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
