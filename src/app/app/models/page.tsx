import { ModelSettingsCard } from "@/components/model-settings-card";
import {
  SettingsCard,
  SettingsRow,
  SettingsSection,
  StatusBadge,
} from "@/components/settings-card";
import { requirePageViewer } from "@/lib/auth";
import { explainDefaultCodingAgent } from "@/lib/coding-agents";
import {
  getActiveModelRef,
  getModelFailoverRefs,
  gatewayConfigured,
  listModelProviderStatuses,
  readModelPreference,
} from "@/lib/models";
import { configuredSandboxRunnerKey, sandboxRuntimeReady } from "@/lib/sandbox";

export default async function ModelsPage() {
  const viewer = await requirePageViewer();
  void viewer;

  const [preference, sandboxReady] = await Promise.all([
    readModelPreference(),
    sandboxRuntimeReady(),
  ]);
  const providers = listModelProviderStatuses();
  const activeRef = getActiveModelRef();
  const failoverRefs = getModelFailoverRefs();
  const gatewayReady = gatewayConfigured();
  const sandboxRunner = configuredSandboxRunnerKey();
  const auto = explainDefaultCodingAgent();

  return (
    <div className="mx-auto w-full max-w-[720px] space-y-8 px-5 py-6 md:px-8 md:py-8">
      <div>
        <p className="text-[12px] text-[var(--console-faint)]">AI providers</p>
        <h1 className="mt-0.5 text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
          Models
        </h1>
        <p className="mt-1 max-w-xl text-[13px] text-[var(--console-muted)]">
          Forge chat and agent stages use Vercel AI Gateway. Builds run through
          the Consol harness inside a Vercel Sandbox.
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
        title="Coding agent"
        intro={
          <p>
            Builds use{" "}
            <span className="font-medium text-[var(--console-ink)]">
              Consol
            </span>
            , because {auto.reason}.
          </p>
        }
      >
        <SettingsCard
          id="consol"
          brand="ai-gateway"
          title="Consol"
          description={
            <>
              Own harness via AI Gateway; tools execute in a Vercel Sandbox. Set{" "}
              <code className="font-mono">AI_GATEWAY_API_KEY</code> and{" "}
              <code className="font-mono">CONSOL_SANDBOX_RUNNER=vercel</code>.
            </>
          }
          badge={
            gatewayReady && (sandboxReady || sandboxRunner === "vercel") ? (
              <StatusBadge tone="ready">Ready</StatusBadge>
            ) : gatewayReady ? (
              <StatusBadge tone="warn">Sandbox not ready</StatusBadge>
            ) : (
              <StatusBadge tone="muted">Set AI_GATEWAY_API_KEY</StatusBadge>
            )
          }
        >
          <SettingsRow title="Runner">
            <p className="text-[12px] text-[var(--console-muted)]">
              {sandboxRunner
                ? `Active runner: ${sandboxRunner}`
                : "No sandbox runner selected. Set CONSOL_SANDBOX_RUNNER=vercel or provide Vercel credentials."}
            </p>
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
    </div>
  );
}
