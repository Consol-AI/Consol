"use client";

import { useState, useTransition } from "react";
import { Loader2, Trash2 } from "lucide-react";
import {
  clearCursorApiKeyAction,
  saveCursorApiKeyAction,
} from "@/app/actions";
import { SettingsRow, StatusBadge } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Props = {
  connected: boolean;
  accountLogin?: string | null;
  envFallbackConfigured?: boolean;
};

/** "Cloud Agents API key" row inside the Cursor coding agent card. */
export function CursorApiKeyRow({
  connected,
  accountLogin,
  envFallbackConfigured,
}: Props) {
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function save() {
    setError(null);
    setNotice(null);
    const formData = new FormData();
    formData.set("apiKey", apiKey);
    startTransition(async () => {
      try {
        await saveCursorApiKeyAction(formData);
        setApiKey("");
        setNotice("Cursor API key saved for this workspace.");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not save key.");
      }
    });
  }

  function clear() {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      try {
        await clearCursorApiKeyAction();
        setNotice("Cursor API key removed.");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not clear key.");
      }
    });
  }

  return (
    <SettingsRow
      title="Cloud Agents API key"
      badge={
        connected ? (
          <StatusBadge tone="ready">Saved</StatusBadge>
        ) : envFallbackConfigured ? (
          <StatusBadge tone="ready">Deployment key</StatusBadge>
        ) : (
          <StatusBadge tone="muted">Not configured</StatusBadge>
        )
      }
    >
      {connected ? (
        <p className="text-[12px] text-[var(--console-muted)]">
          Stored as{" "}
          <span className="font-medium text-[var(--console-ink)]">
            {accountLogin || "API key"}
          </span>
          . The secret is encrypted at rest and never shown again.
        </p>
      ) : (
        <p className="text-[12px] text-[var(--console-muted)]">
          Create a key in the Cursor dashboard under API Keys.
          {envFallbackConfigured
            ? " This deployment already provides a key, used when none is saved here."
            : " Without a key, Cursor builds run as dry runs."}
        </p>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          type="password"
          autoComplete="off"
          placeholder={connected ? "Replace API key…" : "Cursor API key"}
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          className="h-9 flex-1 text-[13px]"
        />
        <Button
          type="button"
          size="sm"
          className="h-9"
          disabled={pending || !apiKey.trim()}
          onClick={save}
        >
          {pending ? <Loader2 className="size-3.5 animate-spin" /> : null}
          Save key
        </Button>
        {connected ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-9"
            disabled={pending}
            onClick={clear}
          >
            <Trash2 className="size-3.5" />
            Remove
          </Button>
        ) : null}
      </div>

      {error || notice ? (
        <p
          className={
            error
              ? "text-[12px] text-red-700"
              : "text-[12px] text-[var(--console-accent)]"
          }
        >
          {error ?? notice}
        </p>
      ) : null}
    </SettingsRow>
  );
}
