"use client";

import { useState, useSyncExternalStore, type FormEvent } from "react";
import Link from "next/link";
import {
  CalendarClock,
  Check,
  Copy,
  KeyRound,
  Loader2,
  Plus,
  Trash2,
  Webhook,
} from "lucide-react";
import {
  createTriggerAction,
  deleteTriggerAction,
  rotateTriggerTokenAction,
  updateTriggerAction,
  type TriggerActionResult,
} from "@/app/flow-actions";
import { Button } from "@/components/ui/button";
import type { ScheduleConfig, TriggerKind } from "@/lib/flows/trigger-kinds";
import type { FlowTriggerEvent, FlowTriggerSummary } from "@/lib/flows/triggers";
import { formatRelativeTime } from "@/lib/issues/stage-meta";
import { workItemHref } from "@/lib/work-links";
import { cn } from "@/lib/utils";

const inputClass =
  "w-full rounded-md border border-[var(--console-line)] bg-white px-2.5 py-1.5 text-[12px] text-[var(--console-ink)] outline-none transition placeholder:text-[var(--console-faint)] focus:border-[var(--console-accent)]";

const STATUS_STYLES: Record<FlowTriggerEvent["status"], string> = {
  started: "bg-emerald-50 text-emerald-700",
  skipped: "bg-[var(--console-panel)] text-[var(--console-muted)]",
  rejected: "bg-amber-50 text-amber-800",
  failed: "bg-red-50 text-red-700",
  pending: "bg-[var(--console-accent-soft)] text-[var(--console-accent)]",
};

function useOrigin(): string {
  return useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );
}

function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      title={`Copy ${label}`}
      aria-label={`Copy ${label}`}
      onClick={() => {
        void navigator.clipboard.writeText(value).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? <Check /> : <Copy />}
    </Button>
  );
}

function When({ iso, future = false }: { iso: string | null; future?: boolean }) {
  if (!iso) return <span>never</span>;
  return (
    <time dateTime={iso} title={iso} suppressHydrationWarning>
      {future ? new Date(iso).toLocaleString() : formatRelativeTime(iso)}
    </time>
  );
}

type AddState = {
  kind: TriggerKind;
  name: string;
  cron: string;
  timezone: string;
  title: string;
  brief: string;
  repo: string;
};

function emptyAdd(): AddState {
  return {
    kind: "api",
    name: "",
    cron: "0 9 * * 1-5",
    timezone: browserTimezone(),
    title: "Daily check {{date}}",
    brief: "",
    repo: "",
  };
}

/**
 * Add and manage a flow's triggers (API and schedule). Manual starts from
 * Work are always available for active flows and aren't listed as a trigger.
 */
export function FlowTriggersPanel({
  flowKey,
  initialTriggers,
  collectsRepo = false,
  flowActive = true,
  compact = false,
}: {
  flowKey: string;
  initialTriggers: FlowTriggerSummary[];
  collectsRepo?: boolean;
  flowActive?: boolean;
  compact?: boolean;
}) {
  const origin = useOrigin();
  const [triggers, setTriggers] = useState(initialTriggers);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<{ id: string; token: string } | null>(null);
  const [adding, setAdding] = useState<AddState | null>(null);

  async function run(
    key: string,
    action: () => Promise<TriggerActionResult>,
  ): Promise<TriggerActionResult | null> {
    setBusy(key);
    setError(null);
    try {
      const result = await action();
      if (!result.ok) {
        setError(result.error);
        return result;
      }
      setTriggers(result.triggers);
      return result;
    } catch {
      setError("Something went wrong. Try again.");
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function submitAdd(event: FormEvent) {
    event.preventDefault();
    if (!adding) return;
    const before = new Set(triggers.map((t) => t.id));
    const result = await run("add", () =>
      createTriggerAction({
        flowKey,
        kind: adding.kind,
        name: adding.name,
        config:
          adding.kind === "schedule"
            ? {
                cron: adding.cron,
                timezone: adding.timezone,
                inputs: { title: adding.title, brief: adding.brief, repo: adding.repo },
              }
            : {},
      }),
    );
    if (result?.ok) {
      setAdding(null);
      const created = result.triggers.find((t) => !before.has(t.id));
      if (created && result.token) setRevealed({ id: created.id, token: result.token });
    }
  }

  return (
    <section className={cn(compact ? "p-4" : "")}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[13px] font-semibold text-[var(--console-ink)]">Triggers</h2>
          <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--console-muted)]">
            Start this flow from an API call or on a schedule. It can always be
            started by hand from Work.
          </p>
        </div>
        {adding ? null : (
          <Button
            variant="outline"
            size="xs"
            className="shrink-0 border-[var(--console-line)]"
            onClick={() => setAdding(emptyAdd())}
          >
            <Plus />
            Add
          </Button>
        )}
      </div>

      {!flowActive ? (
        <p className="mt-2 rounded-md bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800">
          This flow isn&apos;t active. Triggers record a skipped event until you
          save &amp; activate it.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 rounded-md bg-red-50 px-2 py-1.5 text-[11px] text-red-700">
          {error}
        </p>
      ) : null}

      {adding ? (
        <form
          onSubmit={(event) => void submitAdd(event)}
          className="mt-3 space-y-2 rounded-lg p-3 ring-1 ring-[var(--console-line)]"
        >
          <div className="flex gap-1.5" role="radiogroup" aria-label="Trigger type">
            {(["api", "schedule"] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                role="radio"
                aria-checked={adding.kind === kind}
                onClick={() => setAdding({ ...adding, kind })}
                className={cn(
                  "inline-flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] ring-1",
                  adding.kind === kind
                    ? "bg-[var(--console-accent-soft)] text-[var(--console-accent)] ring-[var(--console-accent)]"
                    : "text-[var(--console-muted)] ring-[var(--console-line)]",
                )}
              >
                {kind === "api" ? <Webhook className="size-3" /> : <CalendarClock className="size-3" />}
                {kind === "api" ? "API" : "Schedule"}
              </button>
            ))}
          </div>
          <input
            className={inputClass}
            placeholder={adding.kind === "api" ? "Name, e.g. Support desk" : "Name, e.g. Weekday triage"}
            aria-label="Trigger name"
            maxLength={80}
            value={adding.name}
            onChange={(event) => setAdding({ ...adding, name: event.target.value })}
          />
          {adding.kind === "schedule" ? (
            <>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1 text-[11px] text-[var(--console-muted)]">
                  Cron (min hour day month weekday)
                  <input
                    className={cn(inputClass, "font-mono")}
                    value={adding.cron}
                    onChange={(event) => setAdding({ ...adding, cron: event.target.value })}
                  />
                </label>
                <label className="space-y-1 text-[11px] text-[var(--console-muted)]">
                  Timezone
                  <input
                    className={inputClass}
                    value={adding.timezone}
                    onChange={(event) => setAdding({ ...adding, timezone: event.target.value })}
                  />
                </label>
              </div>
              <label className="block space-y-1 text-[11px] text-[var(--console-muted)]">
                Title (use {"{{date}}"} or {"{{datetime}}"})
                <input
                  className={inputClass}
                  value={adding.title}
                  maxLength={200}
                  onChange={(event) => setAdding({ ...adding, title: event.target.value })}
                />
              </label>
              <label className="block space-y-1 text-[11px] text-[var(--console-muted)]">
                Brief
                <textarea
                  className={cn(inputClass, "min-h-16 resize-y")}
                  value={adding.brief}
                  onChange={(event) => setAdding({ ...adding, brief: event.target.value })}
                />
              </label>
              {collectsRepo ? (
                <label className="block space-y-1 text-[11px] text-[var(--console-muted)]">
                  Repository (optional)
                  <input
                    className={inputClass}
                    placeholder="owner/repo"
                    value={adding.repo}
                    onChange={(event) => setAdding({ ...adding, repo: event.target.value })}
                  />
                </label>
              ) : null}
            </>
          ) : (
            <p className="text-[11px] text-[var(--console-faint)]">
              You&apos;ll get a token once. Callers send it as a bearer token.
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" size="xs" onClick={() => setAdding(null)}>
              Cancel
            </Button>
            <Button type="submit" size="xs" disabled={busy === "add"}>
              {busy === "add" ? <Loader2 className="animate-spin" /> : null}
              Create trigger
            </Button>
          </div>
        </form>
      ) : null}

      <ul className="mt-3 space-y-2">
        {triggers.length === 0 && !adding ? (
          <li className="text-[11px] text-[var(--console-faint)]">No triggers yet.</li>
        ) : null}
        {triggers.map((trigger) => {
          const url = `${origin}/api/triggers/${trigger.id}/run`;
          const schedule = trigger.kind === "schedule" ? (trigger.config as ScheduleConfig) : null;
          const token = revealed?.id === trigger.id ? revealed.token : null;
          return (
            <li key={trigger.id} className="rounded-lg p-2.5 ring-1 ring-[var(--console-line)]">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--console-ink)]">
                    {trigger.kind === "api" ? (
                      <Webhook className="size-3 text-[var(--console-muted)]" aria-hidden />
                    ) : (
                      <CalendarClock className="size-3 text-[var(--console-muted)]" aria-hidden />
                    )}
                    <span className="truncate">{trigger.name}</span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--console-faint)]">
                    {trigger.kind === "api" ? "API" : "Schedule"} · last fired{" "}
                    <When iso={trigger.lastFiredAt} />
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <label className="flex items-center gap-1 text-[11px] text-[var(--console-muted)]">
                    <input
                      type="checkbox"
                      className="accent-[var(--console-accent)]"
                      checked={trigger.enabled}
                      disabled={busy !== null}
                      onChange={(event) =>
                        void run(`toggle:${trigger.id}`, () =>
                          updateTriggerAction({ id: trigger.id, enabled: event.target.checked }),
                        )
                      }
                    />
                    On
                  </label>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    title="Delete trigger"
                    aria-label={`Delete ${trigger.name}`}
                    disabled={busy !== null}
                    onClick={() => {
                      if (!window.confirm(`Delete the trigger "${trigger.name}"?`)) return;
                      void run(`delete:${trigger.id}`, () => deleteTriggerAction({ id: trigger.id }));
                    }}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>

              {trigger.kind === "api" ? (
                <div className="mt-2 space-y-1.5">
                  <div className="flex items-center gap-1">
                    <code className="min-w-0 flex-1 truncate rounded bg-[var(--console-panel)] px-1.5 py-1 font-mono text-[10px] text-[var(--console-muted)]">
                      POST {url}
                    </code>
                    <CopyButton value={url} label="URL" />
                  </div>
                  {token ? (
                    <div className="rounded-md bg-amber-50 p-2 text-[11px] text-amber-900">
                      <p className="font-medium">Copy this token now — it won&apos;t be shown again.</p>
                      <div className="mt-1 flex items-center gap-1">
                        <code className="min-w-0 flex-1 truncate font-mono text-[10px]">{token}</code>
                        <CopyButton value={token} label="token" />
                      </div>
                      <div className="mt-1 flex items-center gap-1">
                        <code className="min-w-0 flex-1 truncate font-mono text-[10px]">
                          {`curl -X POST ${url} -H "Authorization: Bearer ${token}" -H "Content-Type: application/json" -d '{"inputs":{"title":"…","brief":"…"}}'`}
                        </code>
                        <CopyButton
                          value={`curl -X POST ${url} -H "Authorization: Bearer ${token}" -H "Content-Type: application/json" -d '{"inputs":{"title":"…","brief":"…"}}'`}
                          label="curl example"
                        />
                      </div>
                    </div>
                  ) : (
                    <Button
                      variant="outline"
                      size="xs"
                      className="border-[var(--console-line)]"
                      disabled={busy !== null}
                      onClick={() => {
                        if (
                          trigger.hasToken &&
                          !window.confirm("Create a new token? The current one stops working.")
                        ) {
                          return;
                        }
                        void run(`rotate:${trigger.id}`, () =>
                          rotateTriggerTokenAction({ id: trigger.id }),
                        ).then((result) => {
                          if (result?.ok && result.token) {
                            setRevealed({ id: trigger.id, token: result.token });
                          }
                        });
                      }}
                    >
                      <KeyRound />
                      {trigger.hasToken ? "New token" : "Create token"}
                    </Button>
                  )}
                </div>
              ) : schedule ? (
                <p className="mt-2 text-[11px] text-[var(--console-muted)]">
                  <code className="font-mono">{schedule.cron}</code> · {schedule.timezone}
                  <br />
                  Next run:{" "}
                  {trigger.enabled ? <When iso={trigger.nextRunAt} future /> : "paused"}
                </p>
              ) : null}

              {trigger.lastError ? (
                <p className="mt-1.5 text-[11px] text-amber-800">Last attempt: {trigger.lastError}</p>
              ) : null}

              {trigger.events.length ? (
                <details className="mt-2">
                  <summary className="cursor-pointer text-[11px] text-[var(--console-muted)]">
                    Recent events ({trigger.events.length})
                  </summary>
                  <ul className="mt-1.5 space-y-1">
                    {trigger.events.map((event) => (
                      <li key={event.id} className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className={cn("rounded px-1 py-px text-[10px] font-medium", STATUS_STYLES[event.status])}>
                          {event.status}
                        </span>
                        <span className="text-[var(--console-faint)]">
                          <When iso={event.createdAt} />
                        </span>
                        {event.workItemId ? (
                          <Link
                            href={workItemHref({ id: event.workItemId })}
                            className="text-[var(--console-accent)] hover:underline"
                          >
                            Open work item
                          </Link>
                        ) : null}
                        {event.error ? (
                          <span className="w-full text-[var(--console-muted)]">{event.error}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
