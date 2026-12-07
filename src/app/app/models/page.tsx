import { LocalCliStatus } from "@/components/local-cli-status";
import { ModelSettingsCard } from "@/components/model-settings-card";
import { requirePageViewer } from "@/lib/auth";
import { probeLocalClis } from "@/lib/integrations/local-clis";
import {
  getActiveModelRef,
  getModelFailoverRefs,
  listConfiguredModelOptions,
  readModelPreference,
} from "@/lib/models";

export default async function ModelsPage() {
  await requirePageViewer();

  const [preference, localClis] = await Promise.all([
    readModelPreference(),
    probeLocalClis(),
  ]);
  const options = listConfiguredModelOptions();
  const activeRef = getActiveModelRef();
  const failoverRefs = getModelFailoverRefs();
  const claudeCli = localClis.find((p) => p.key === "claude") ?? null;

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
          Choose the model Forge and agent stages use. If it hits a rate
          limit or capacity error, Consol moves to the next configured
          provider automatically.
        </p>
      </div>

      {claudeCli ? <LocalCliStatus probes={[claudeCli]} /> : null}

      <ModelSettingsCard
        options={options}
        activeRef={activeRef}
        failoverRefs={failoverRefs}
        preferenceRef={preference?.modelRef ?? null}
      />
    </div>
  );
}
