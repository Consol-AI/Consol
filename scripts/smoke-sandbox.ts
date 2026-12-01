/**
 * Smoke-test the sandbox runtime against local Docker.
 *
 *   docker build -f Dockerfile.sandbox -t consol-sandbox:local .
 *   npm run smoke:sandbox
 *
 * Exits 0 with a skip message when Docker is unavailable.
 */
import {
  getSandboxRuntime,
  sandboxImage,
  sandboxRuntimeReady,
} from "../src/lib/sandbox";

async function main() {
  process.env.CONSOL_SANDBOX_RUNNER ??= "docker";

  const runtime = getSandboxRuntime();
  if (!runtime) {
    console.log("skip: CONSOL_SANDBOX_RUNNER is not set to a known runner");
    return;
  }

  if (!(await sandboxRuntimeReady())) {
    console.log(
      `skip: sandbox runner "${runtime.key}" is not ready (is Docker running? image=${sandboxImage()})`,
    );
    return;
  }

  const session = await runtime.create({
    name: `smoke-${Date.now().toString(36)}`,
    labels: { "consol.smoke": "1" },
  });

  try {
    const hello = await session.exec("bash", ["-lc", "echo consol-sandbox-ok"]);
    if (hello.exitCode !== 0 || !hello.stdout.includes("consol-sandbox-ok")) {
      throw new Error(
        `exec failed: exit=${hello.exitCode} stdout=${hello.stdout} stderr=${hello.stderr}`,
      );
    }

    await session.writeFiles([
      { path: "/workspace/smoke.txt", content: "ping\n" },
    ]);
    const read = await session.readFile("/workspace/smoke.txt");
    if (read?.toString("utf8") !== "ping\n") {
      throw new Error(`readFile mismatch: ${read?.toString("utf8")}`);
    }

    console.log(
      JSON.stringify(
        {
          ok: true,
          runner: session.meta.runner,
          image: session.meta.image,
          id: session.id.slice(0, 12),
        },
        null,
        2,
      ),
    );
  } finally {
    await session.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
