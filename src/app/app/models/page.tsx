import { ConnectorLogoTile } from "@/components/connector-logo";
import { CursorApiKeyCard } from "@/components/cursor-api-key-card";
import { LocalCliStatus } from "@/components/local-cli-status";
import { ModelSettingsCard } from "@/components/model-settings-card";
import { requirePageViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { cursorEnvApiKey } from "@/lib/integrations/cursor/client";
import { getPublicCursorConnection } from "@/lib/integrations/cursor/credentials";
import { probeLocalClis } from "@/lib/integrations/local-clis";
import {
  getActiveModelRef,
  getModelFailoverRefs,
  listConfiguredModelOptions,
  readModelPreference,
} from "@/lib/models";

export default async function ModelsPage() {
  const viewer = await requirePageViewer();

  const org = await ensureWorkspace(viewer);
  const [preference, localClis, cursorConnection] = await Promise.all([
    readModelPreference(),
    probeLocalClis(),
    getPublicCursorConnection(org.id),
  ]);
  const options = listConfiguredModelOptions();
  const activeRef = getActiveModelRef();
  const failoverRefs = getModelFailoverRefs();
  const claudeCli = localClis.find((p) => p.key === "claude") ?? null;
  const cursorCli = localClis.find((p) => p.key === "cursor") ?? null;
  const cursorConnected =
    cursorConnection?.status === "connected" &&
    Boolean(cursorConnection.account_login);

  return (
    <div className="mx-auto w-full max-w-[720px] space-y-6 px-5 py-6 md:px-8 md:py-8">
      <div>
        <p className="text-[12px] text-[var(--console-faint)]">
          AI providers
        </p>
        <h1 className="mt-0.5 text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
          Models
        </h1>
        <p className="mt-1 max-w-xl text-[13px] text-[var(--console-muted)]">
          Choose the model Forge and agent stages use, and connect the coding
          agent the Build stage uses. If a model hits a rate limit or capacity
          error, Consol moves to the next configured provider automatically.
        </p>
      </div>

      {claudeCli ? <LocalCliStatus probes={[claudeCli]} /> : null}

      <ModelSettingsCard
        options={options}
        activeRef={activeRef}
        failoverRefs={failoverRefs}
        preferenceRef={preference?.modelRef ?? null}
      />

      <section id="cursor" className="scroll-mt-6 space-y-4 pt-2">
        <div>
          <p className="text-[12px] text-[var(--console-faint)]">
            Coding agents
          </p>
          <div className="mt-1 flex items-center gap-3">
            <ConnectorLogoTile connectorKey="cursor" size="lg" />
            <h2 className="text-[17px] font-semibold tracking-tight text-[var(--console-ink)]">
              Cursor
            </h2>
          </div>
          <p className="mt-1 max-w-xl text-[13px] text-[var(--console-muted)]">
            The Build stage launches Cursor Cloud Agents against the work
            item&apos;s GitHub repository. Add an API key for the workspace, or
            use the Cursor CLI already signed in on this machine.
          </p>
        </div>

        {cursorCli ? <LocalCliStatus probes={[cursorCli]} /> : null}

        <CursorApiKeyCard
          connected={cursorConnected}
          accountLogin={cursorConnection?.account_login}
          envFallbackConfigured={Boolean(cursorEnvApiKey())}
          localCliReady={Boolean(cursorCli?.authenticated)}
        />
      </section>
    </div>
  );
}
