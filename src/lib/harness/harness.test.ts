import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createFakeSandboxRuntime } from "@/lib/sandbox";
import { buildSandboxTools } from "@/lib/harness/tools";

describe("buildSandboxTools", () => {
  it("reads and writes files through the sandbox session", async () => {
    const runtime = createFakeSandboxRuntime();
    const session = await runtime.create();
    const tools = buildSandboxTools(session, "/work");

    const wrote = await tools.write_file.execute!(
      { path: "hello.txt", content: "hi" },
      { toolCallId: "1", messages: [], abortSignal: new AbortController().signal },
    );
    assert.match(String(wrote), /Wrote/);

    const read = await tools.read_file.execute!(
      { path: "/work/hello.txt" },
      { toolCallId: "2", messages: [], abortSignal: new AbortController().signal },
    );
    assert.equal(read, "hi");
  });
});
