"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import {
  clearModelPreferenceAction,
  saveModelPreferenceAction,
} from "@/app/actions";
import { BrandLogoTile, type BrandKey } from "@/components/brand-logo";
import { SettingsCard, StatusBadge } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import type { ModelProviderKey, ModelProviderStatus } from "@/lib/models";
import { writeStoredModelRef } from "@/components/model-picker";
import { cn } from "@/lib/utils";

const PROVIDER_BRANDS: Record<ModelProviderKey, BrandKey> = {
  anthropic: "claude",
  "claude-cli": "claude",
  "grok-cli": "grok",
  openai: "openai",
  gateway: "ai-gateway",
};

type Props = {
  providers: ModelProviderStatus[];
  activeRef: string | null;
  failoverRefs: string[];
  preferenceRef: string | null;
};

export function ModelSettingsCard({
  providers,
  activeRef,
  failoverRefs,
  preferenceRef,
}: Props) {
  const options = providers.flatMap((p) => (p.option ? [p.option] : []));
  const [selected, setSelected] = useState(
    preferenceRef ?? activeRef ?? options[0]?.ref ?? "",
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save() {
    setError(null);
    setNotice(null);
    const formData = new FormData();
    formData.set("modelRef", selected);
    startTransition(async () => {
      try {
        await saveModelPreferenceAction(formData);
        writeStoredModelRef(selected);
        setNotice(`Primary model set to ${selected}.`);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not save.");
      }
    });
  }

  function clear() {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      try {
        await clearModelPreferenceAction();
        writeStoredModelRef(null);
        setNotice("Preference cleared. Using the workspace default model.");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not clear.");
      }
    });
  }

  const activeProvider = activeRef?.split(":")[0] ?? null;
  const failoverProviders = failoverRefs.map((ref) => ref.split(":")[0]);

  return (
    <SettingsCard
      id="text-models"
      brand="text-models"
      title="Text models"
      description="Pick the primary provider for Forge chat and agent stages. When it hits a rate limit or capacity error, Consol automatically tries the rest of the failover chain."
      badge={
        options.length > 0 ? (
          <StatusBadge tone="ready">
            {options.length} configured
          </StatusBadge>
        ) : (
          <StatusBadge tone="muted">Not configured</StatusBadge>
        )
      }
    >
      <fieldset className="px-4 py-3">
        <legend className="sr-only">Primary model</legend>
        <ul className="space-y-1.5">
          {providers.map((status) => {
            const option = status.option;
            const checked = option ? selected === option.ref : false;
            const failoverIndex = failoverProviders.indexOf(status.provider);
            return (
              <li key={status.provider}>
                <label
                  className={cn(
                    "flex items-center gap-3 rounded-lg px-2.5 py-2 ring-1 ring-transparent",
                    option
                      ? "cursor-pointer hover:bg-[var(--console-panel)]/50"
                      : "cursor-not-allowed opacity-60",
                    checked &&
                      "bg-[var(--console-panel)]/50 ring-[var(--console-line)]",
                  )}
                >
                  <input
                    type="radio"
                    name="model-ref"
                    value={option?.ref ?? ""}
                    checked={checked}
                    disabled={!option || pending}
                    onChange={() => option && setSelected(option.ref)}
                    className="accent-[var(--console-accent)]"
                  />
                  <BrandLogoTile brand={PROVIDER_BRANDS[status.provider]} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-medium text-[var(--console-ink)]">
                      {status.label}
                    </span>
                    <span className="block truncate font-mono text-[11px] text-[var(--console-faint)]">
                      {option ? option.ref : status.setupHint}
                    </span>
                  </span>
                  {option && status.provider === activeProvider ? (
                    <StatusBadge tone="ready">Primary</StatusBadge>
                  ) : option && failoverIndex > 0 ? (
                    <StatusBadge tone="muted">
                      Failover {failoverIndex}
                    </StatusBadge>
                  ) : !option ? (
                    <StatusBadge tone="muted">Not configured</StatusBadge>
                  ) : null}
                </label>
              </li>
            );
          })}
        </ul>
      </fieldset>

      <div className="space-y-3 px-4 py-3">
        {options.length === 0 ? (
          <p className="text-[12px] text-[var(--console-muted)]">
            No model providers are configured yet. Install and sign in to the
            Grok or Claude CLI on this machine, or ask an administrator to add
            a Claude API, OpenAI API or AI Gateway key to this deployment.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              className="h-9"
              disabled={pending || !selected}
              onClick={save}
            >
              {pending ? <Loader2 className="size-3.5 animate-spin" /> : null}
              Use this model
            </Button>
            {preferenceRef ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-9"
                disabled={pending}
                onClick={clear}
              >
                Clear preference
              </Button>
            ) : null}
          </div>
        )}

        {activeRef ? (
          <div className="rounded-lg bg-[var(--console-panel)]/50 px-3 py-2.5 text-[12px] text-[var(--console-muted)] ring-1 ring-[var(--console-line)]">
            <p>
              Active now:{" "}
              <span className="font-mono text-[var(--console-ink)]">
                {activeRef}
              </span>
            </p>
            {failoverRefs.length > 1 ? (
              <p className="mt-1.5">
                Failover:{" "}
                <span className="font-mono text-[var(--console-ink)]">
                  {failoverRefs.join(" → ")}
                </span>
              </p>
            ) : (
              <p className="mt-1.5">
                Only one provider is configured. Add another to hand off
                automatically when this one is rate limited.
              </p>
            )}
          </div>
        ) : null}

        {error ? (
          <p className="rounded-md bg-red-50 px-2.5 py-1.5 text-[12px] text-red-700">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="rounded-md bg-[var(--console-accent-soft)] px-2.5 py-1.5 text-[12px] text-[var(--console-accent)]">
            {notice}
          </p>
        ) : null}
      </div>
    </SettingsCard>
  );
}
