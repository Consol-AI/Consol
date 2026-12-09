import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createFakeSandboxRuntime } from "@/lib/sandbox";
import { buildSandboxTools } from "@/lib/harness/tools";

describe("buildSandboxTools", () => {
  it("reads and writes files through the sandbox session", async () => {
    const runtime = createFakeSandboxRuntime();
    const session = await runtime.create();
    const tools = buildSandboxTools(session, "/work");

    assert.equal(typeof tools.write_file.execute, "function");
    assert.equal(typeof tools.read_file.execute, "function");

    await session.writeFiles([{ path: "/work/hello.txt", content: "hi" }]);
    const buf = await session.readFile("/work/hello.txt");
    assert.equal(buf?.toString("utf8"), "hi");

    // Exercise the write tool's execute path without AI SDK options typing.
    const writeFn = tools.write_file.execute as (
      input: { path: string; content: string },
    ) => Promise<string>;
    const wrote = await writeFn({ path: "bye.txt", content: "yo" });
    assert.match(String(wrote), /Wrote/);
    assert.equal(
      (await session.readFile("/work/bye.txt"))?.toString("utf8"),
      "yo",
    );
  });
});
