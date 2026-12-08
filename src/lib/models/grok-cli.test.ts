import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  grokCliConfigured,
  grokCliPath,
  isGrokCliBinary,
} from "@/lib/models/grok-cli";

describe("grokCliPath", () => {
  it("honors CONSOL_GROK_BIN when the file exists", () => {
    const dir = mkdtempSync(join(tmpdir(), "consol-grok-"));
    const bin = join(dir, "grok");
    writeFileSync(bin, "#!/bin/sh\n");
    assert.equal(
      grokCliPath({ CONSOL_GROK_BIN: bin, PATH: "" }),
      bin,
    );
  });

  it("finds the official installer location under GROK_HOME/bin", () => {
    const home = mkdtempSync(join(tmpdir(), "consol-grok-home-"));
    mkdirSync(join(home, "bin"));
    const bin = join(home, "bin", "grok");
    writeFileSync(bin, "#!/bin/sh\n");
    assert.equal(
      grokCliPath({ GROK_HOME: home, PATH: "/empty" }),
      bin,
    );
    assert.equal(
      grokCliConfigured({ GROK_HOME: home, PATH: "/empty" }),
      true,
    );
  });
});

describe("isGrokCliBinary", () => {
  it("detects the installer agent symlink as Grok", () => {
    const dir = mkdtempSync(join(tmpdir(), "consol-grok-link-"));
    const real = join(dir, "grok-linux-x86_64");
    writeFileSync(real, "#!/bin/sh\n");
    const agent = join(dir, "agent");
    const grok = join(dir, "grok");
    symlinkSync(real, agent);
    symlinkSync(real, grok);
    assert.equal(isGrokCliBinary(agent), true);
  });
});
