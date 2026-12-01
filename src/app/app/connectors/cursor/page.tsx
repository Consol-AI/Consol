import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CursorApiKeyCard } from "@/components/cursor-api-key-card";
import { LocalCliStatus } from "@/components/local-cli-status";
import { requirePageViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { cursorEnvApiKey } from "@/lib/integrations/cursor/client";
import { getPublicCursorConnection } from "@/lib/integrations/cursor/credentials";
import { probeLocalClis } from "@/lib/integrations/local-clis";

export default async function CursorConnectorPage() {
  const viewer = await requirePageViewer();

  const org = await ensureWorkspace(viewer);
  const [connection, localClis] = await Promise.all([
    getPublicCursorConnection(org.id),
    probeLocalClis(),
  ]);
  const connected =
    connection?.status === "connected" && Boolean(connection.account_login);
  const cursorCli = localClis.find((p) => p.key === "cursor") ?? null;

  return (
    <div className="mx-auto w-full max-w-[720px] space-y-6 px-5 py-6 md:px-8 md:py-8">
      <div>
        <Link
          href="/app/connectors"
          className="inline-flex items-center gap-1.5 text-[12px] text-[var(--console-faint)] transition hover:text-[var(--console-accent)]"
        >
          <ArrowLeft className="size-3" />
          Connectors
        </Link>
        <h1 className="mt-2 text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
          Cursor
        </h1>
        <p className="mt-1 max-w-xl text-[13px] text-[var(--console-muted)]">
          The Build stage launches Cursor Cloud Agents against the work
          item&apos;s GitHub repository. Locally, an authenticated Cursor CLI
          (`agent login`) also marks this connector ready. Or set
          CURSOR_API_KEY / paste a key below.
        </p>
      </div>

      {cursorCli ? <LocalCliStatus probes={[cursorCli]} /> : null}

      <CursorApiKeyCard
        connected={connected}
        accountLogin={connection?.account_login}
        envFallbackConfigured={Boolean(cursorEnvApiKey())}
        localCliReady={Boolean(cursorCli?.authenticated)}
      />
    </div>
  );
}
