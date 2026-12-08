import { CliToolRow, type CliInstallHelp } from "@/components/cli-tool-row";
import { CursorApiKeyRow } from "@/components/cursor-api-key-card";
import { ModelSettingsCard } from "@/components/model-settings-card";
import {
  SettingsCard,
  SettingsRow,
  SettingsSection,
  StatusBadge,
} from "@/components/settings-card";
import { requirePageViewer } from "@/lib/auth";
import { explainDefaultCodingAgent } from "@/lib/coding-agents";
import { ensureWorkspace } from "@/lib/factory";
import { cursorEnvApiKey } from "@/lib/integrations/cursor/client";
import { getPublicCursorConnection } from "@/lib/integrations/cursor/credentials";
import {
  localCliDetectionEnabled,
  probeLocalClis,
  type LocalCliProbe,
} from "@/lib/integrations/local-clis";
import {
  getActiveModelRef,
  getModelFailoverRefs,
  listModelProviderStatuses,
  readModelPreference,
} from "@/lib/models";
import { configuredSandboxRunnerKey } from "@/lib/sandbox";

const CODING_AGENT_NAMES: Record<string, string> = {
  "claude-code": "Claude Code",
  cursor: "Cursor",
  sandbox: "Sandbox",
};

const CLAUDE_INSTALL: CliInstallHelp = {
  // Same package the sandbox image installs (Dockerfile.sandbox).
  command: "npm install -g @anthropic-ai/claude-code",
  signIn: "claude auth login",
  docsUrl: "https://docs.claude.com/en/docs/claude-code/setup",
};

const CURSOR_INSTALL: CliInstallHelp = {
  command: null,
  signIn: "agent login",
  docsUrl: "https://cursor.com/cli",
};

function NotAvailableHere({ name }: { name: string }) {
  return (
    <SettingsRow title="Command-line tool">
      <p className="text-[12px] text-[var(--console-muted)]">
        {name} isn&apos;t detected on this deployment. Local CLI checks run
        only when Consol runs on your own machine (set{" "}
        <code className="font-mono">CONSOL_LOCAL_CLIS=1</code> to force them).
      </p>
    </SettingsRow>
  );
}

function claudeBadge(probe: LocalCliProbe | null, detection: boolean) {
  if (!detection) {
    return <StatusBadge tone="muted">Not available on this deployment</StatusBadge>;
  }
  if (probe?.authenticated) return <StatusBadge tone="ready">Ready</StatusBadge>;
  if (probe?.installed) return <StatusBadge tone="warn">Sign-in needed</StatusBadge>;
  return <StatusBadge tone="muted">Not installed</StatusBadge>;
}

export default async function ModelsPage() {
  const viewer = await requirePageViewer();

  const org = await ensureWorkspace(viewer);
  const [preference, localClis, cursorConnection] = await Promise.all([
    readModelPreference(),
    probeLocalClis(),
    getPublicCursorConnection(org.id),
  ]);
  const detection = localCliDetectionEnabled();
  const providers = listModelProviderStatuses();
  const activeRef = getActiveModelRef();
  const failoverRefs = getModelFailoverRefs();
  const claudeCli = localClis.find((p) => p.key === "claude") ?? null;
  const cursorCli = localClis.find((p) => p.key === "cursor") ?? null;
  const cursorConnected =
    cursorConnection?.status === "connected" &&
    Boolean(cursorConnection.account_login);
  const cursorEnvKey = Boolean(cursorEnvApiKey());
  const cursorReady = cursorConnected || cursorEnvKey;
  const sandboxRunner = configuredSandboxRunnerKey();
  const auto = explainDefaultCodingAgent();

  return (
    <div className="mx-auto w-full max-w-[720px] space-y-8 px-5 py-6 md:px-8 md:py-8">
      <div>
        <p className="text-[12px] text-[var(--console-faint)]">
          AI providers
        </p>
        <h1 className="mt-0.5 text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
          Models
        </h1>
        <p className="mt-1 max-w-xl text-[13px] text-[var(--console-muted)]">
          Choose the model Forge and agent stages use, and set up the coding
          agents the Build stage uses. If a model hits a rate limit or
          capacity error, Consol moves to the next configured provider
          automatically.
        </p>
      </div>

      <SettingsSection title="Text models">
        <ModelSettingsCard
          providers={providers}
          activeRef={activeRef}
          failoverRefs={failoverRefs}
          preferenceRef={preference?.modelRef ?? null}
        />
      </SettingsSection>

      <SettingsSection
        title="Coding agents"
        intro={
          <p>
            Auto uses{" "}
            <span className="font-medium text-[var(--console-ink)]">
              {CODING_AGENT_NAMES[auto.key] ?? auto.key}
            </span>
            , because {auto.reason}.
          </p>
        }
      >
        <SettingsCard
          id="claude-code"
          brand="claude"
          title="Claude Code"
          description={
            <>
              Builds run locally through{" "}
              <code className="font-mono">claude -p</code> in a checkout on
              this machine, then open a pull request with your{" "}
              <code className="font-mono">gh</code> login.
            </>
          }
          badge={claudeBadge(claudeCli, detection)}
        >
          {claudeCli ? (
            <CliToolRow bin="claude" probe={claudeCli} install={CLAUDE_INSTALL} />
          ) : (
            <NotAvailableHere name="The claude CLI" />
          )}
        </SettingsCard>

        <SettingsCard
          id="cursor"
          brand="cursor"
          title="Cursor"
          description="Builds launch Cursor Cloud Agents against the work item's GitHub repository. They need a Cloud Agents API key."
          badge={
            cursorReady ? (
              <StatusBadge tone="ready">Ready</StatusBadge>
            ) : (
              <StatusBadge tone="warn">Dry run</StatusBadge>
            )
          }
        >
          <CursorApiKeyRow
            connected={cursorConnected}
            accountLogin={cursorConnection?.account_login}
            envFallbackConfigured={cursorEnvKey}
          />
          {cursorCli ? (
            <CliToolRow
              bin="agent"
              probe={cursorCli}
              install={CURSOR_INSTALL}
              readyNote="The Build stage doesn't use the local Cursor CLI yet."
            />
          ) : null}
        </SettingsCard>

        <SettingsCard
          id="sandbox"
          brand="sandbox"
          title="Sandbox"
          description="Claude Code in Docker. Each build runs in an isolated container built from Dockerfile.sandbox."
          badge={
            sandboxRunner ? (
              <StatusBadge tone="ready">Ready</StatusBadge>
            ) : (
              <StatusBadge tone="muted">Not configured</StatusBadge>
            )
          }
        >
          <SettingsRow title="Runner">
            <p className="text-[12px] text-[var(--console-muted)]">
              {sandboxRunner ? (
                <>
                  Using the{" "}
                  <code className="font-mono text-[var(--console-ink)]">
                    {sandboxRunner}
                  </code>{" "}
                  runner.
                </>
              ) : (
                <>
                  Set{" "}
                  <code className="font-mono text-[var(--console-ink)]">
                    CONSOL_SANDBOX_RUNNER=docker
                  </code>{" "}
                  and build the sandbox image to enable it.
                </>
              )}
            </p>
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
    </div>
  );
}
