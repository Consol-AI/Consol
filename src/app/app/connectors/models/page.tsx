import Link from "next/link";
import { ArrowLeft } from "lucide-react";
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

export default async function ModelsConnectorPage() {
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
        <Link
          href="/app/connectors"
          className="inline-flex items-center gap-1.5 text-[12px] text-[var(--console-faint)] transition hover:text-[var(--console-accent)]"
        >
          <ArrowLeft className="size-3" />
          Connectors
        </Link>
        <h1 className="mt-2 text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
          Models
        </h1>
        <p className="mt-1 max-w-xl text-[13px] text-[var(--console-muted)]">
          Switch providers when Claude hits hourly limits. Forge and agent
          stages use the primary model first, then fail over to the next
          configured provider on rate-limit or capacity errors. A local{" "}
          <code className="rounded bg-[var(--console-panel)] px-1 py-0.5 text-[11px]">
            claude
          </code>{" "}
          CLI login counts as a configured provider.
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
