"use client";

import { useState, useTransition } from "react";
import { ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { refreshLocalCliStatusAction } from "@/app/actions";
import { SettingsRow, StatusBadge } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import type { LocalCliProbe } from "@/lib/integrations/local-clis";

export type CliInstallHelp = {
  /** Command the user can run themselves; null when there's no one-liner. */
  command: string | null;
  /** Next step after installing, e.g. `claude auth login`. */
  signIn: string;
  docsUrl: string;
};

type Props = {
  /** Binary name shown in mono, e.g. `claude` or `agent`. */
  bin: string;
  probe: LocalCliProbe;
  install: CliInstallHelp;
  /** Extra line shown when the CLI is ready (e.g. "not used by Builds yet"). */
  readyNote?: string;
};

/** "Command-line tool" row inside a coding agent card. */
export function CliToolRow({ bin, probe, install, readyNote }: Props) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function refresh() {
    setError(null);
    startTransition(async () => {
      try {
        await refreshLocalCliStatusAction();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not refresh.");
      }
    });
  }

  return (
    <SettingsRow
      title={
        <>
          Command-line tool{" "}
          <code className="font-mono text-[12px] text-[var(--console-muted)]">
            {bin}
          </code>
        </>
      }
      badge={<CliProbeBadge probe={probe} />}
    >
      <p className="text-[12px] text-[var(--console-muted)]">
        {probe.detail}
        {probe.authenticated && readyNote ? ` ${readyNote}` : null}
      </p>

      {!probe.installed ? (
        <div className="space-y-1.5 rounded-lg bg-[var(--console-panel)]/50 px-3 py-2.5 text-[12px] text-[var(--console-muted)] ring-1 ring-[var(--console-line)]">
          <p>
            Install it on the machine running Consol
            {install.command ? ":" : " by following the vendor instructions."}
          </p>
          {install.command ? (
            <pre className="overflow-x-auto rounded-md bg-[var(--console-surface)] px-2 py-1.5 font-mono text-[12px] text-[var(--console-ink)] ring-1 ring-[var(--console-line)]">
              {install.command}
            </pre>
          ) : null}
          <p>
            Then run{" "}
            <code className="font-mono text-[var(--console-ink)]">
              {install.signIn}
            </code>{" "}
            and refresh the status below.
          </p>
          <a
            href={install.docsUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-[var(--console-accent)] hover:underline"
          >
            Install instructions
            <ExternalLink className="size-3" aria-hidden />
          </a>
        </div>
      ) : !probe.authenticated ? (
        <p className="text-[12px] text-[var(--console-muted)]">
          Next: run{" "}
          <code className="font-mono text-[var(--console-ink)]">
            {install.signIn}
          </code>{" "}
          in a terminal, then refresh the status.
        </p>
      ) : null}

      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8"
          disabled={pending}
          onClick={refresh}
        >
          {pending ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <RefreshCw className="size-3.5" />
          )}
          Refresh status
        </Button>
        {error ? (
          <span className="text-[12px] text-red-700">{error}</span>
        ) : null}
      </div>
    </SettingsRow>
  );
}

export function CliProbeBadge({ probe }: { probe: LocalCliProbe }) {
  if (probe.authenticated) return <StatusBadge tone="ready">Ready</StatusBadge>;
  if (probe.installed) {
    return <StatusBadge tone="warn">Sign-in needed</StatusBadge>;
  }
  return <StatusBadge tone="muted">Not installed</StatusBadge>;
}
