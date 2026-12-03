"use client";

import { useActionState, useState } from "react";
import { Trash2 } from "lucide-react";
import {
  deleteFactAction,
  saveFactAction,
  type FactFormState,
} from "@/app/facts-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FACT_SOURCE_OPTIONS } from "@/lib/facts/sources";
import type { FactSourceKind, SemanticMetric } from "@/lib/facts/types";
import { cn } from "@/lib/utils";

const INITIAL: FactFormState = { error: null };

function staticValueDefault(metric?: SemanticMetric): string {
  if (!metric || metric.sourceKind !== "static") return "";
  const value = (metric.sourceConfig as { value?: unknown }).value;
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

function httpDefaults(metric?: SemanticMetric) {
  if (!metric || metric.sourceKind !== "http") {
    return { url: "", path: "", headerName: "", headerValue: "" };
  }
  const config = metric.sourceConfig as {
    url?: string;
    path?: string;
    headers?: Record<string, string>;
  };
  const entries = Object.entries(config.headers ?? {});
  return {
    url: config.url ?? "",
    path: config.path ?? "",
    headerName: entries[0]?.[0] ?? "",
    headerValue: entries[0]?.[1] ?? "",
  };
}

export function FactEditor({ metric }: { metric?: SemanticMetric }) {
  const [state, formAction, pending] = useActionState(saveFactAction, INITIAL);
  const [kind, setKind] = useState<FactSourceKind>(
    metric?.sourceKind ?? "manual",
  );
  const http = httpDefaults(metric);

  return (
    <div className="space-y-3">
      <form
        action={formAction}
        className="overflow-hidden rounded-xl bg-[var(--console-surface)] shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]"
      >
        {metric ? <input type="hidden" name="metricId" value={metric.id} /> : null}

        <div className="space-y-3 border-b border-[var(--console-line)] px-4 py-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
                Name
              </span>
              <Input
                name="name"
                defaultValue={metric?.name ?? ""}
                placeholder="Monthly active users"
                maxLength={200}
                required
                className="mt-1 text-[13px]"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
                Key
              </span>
              <Input
                name="key"
                defaultValue={metric?.key ?? ""}
                placeholder="monthly_active_users"
                maxLength={64}
                required
                pattern="[a-z][a-z0-9_]*"
                title="Lowercase letters, digits, underscores; start with a letter"
                className="mt-1 font-mono text-[13px]"
              />
            </label>
          </div>

          <label className="block">
            <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
              Meaning
            </span>
            <Textarea
              name="description"
              defaultValue={metric?.description ?? ""}
              placeholder="How this figure is defined — agents use this so they don't invent conflicting numbers."
              className="mt-1 min-h-[72px] text-[13px]"
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
                Unit
              </span>
              <Input
                name="unit"
                defaultValue={metric?.unit ?? ""}
                placeholder="users, %, USD…"
                maxLength={40}
                className="mt-1 text-[13px]"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
                Tags
              </span>
              <Input
                name="tags"
                defaultValue={metric?.tags.join(", ") ?? ""}
                placeholder="growth, finance"
                className="mt-1 text-[13px]"
              />
            </label>
          </div>
        </div>

        <div className="space-y-3 border-b border-[var(--console-line)] px-4 py-4">
          <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
            Source
          </p>
          <div className="flex flex-wrap gap-1.5">
            {FACT_SOURCE_OPTIONS.map((option) => (
              <button
                key={option.kind}
                type="button"
                onClick={() => setKind(option.kind)}
                className={cn(
                  "rounded-md px-2 py-1 text-[12px] transition",
                  kind === option.kind
                    ? "bg-[var(--console-ink)] text-white"
                    : "bg-[var(--console-panel)] text-[var(--console-muted)] hover:text-[var(--console-ink)]",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
          <input type="hidden" name="sourceKind" value={kind} />
          <p className="text-[12px] text-[var(--console-muted)]">
            {FACT_SOURCE_OPTIONS.find((o) => o.kind === kind)?.description}
          </p>

          {kind === "manual" ? (
            <label className="block">
              <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
                Value
              </span>
              <Input
                name="manualValue"
                defaultValue={
                  metric?.sourceKind === "manual" && metric.value != null
                    ? typeof metric.value === "string"
                      ? metric.value
                      : JSON.stringify(metric.value)
                    : ""
                }
                placeholder="12450 or &quot;beta&quot;"
                className="mt-1 font-mono text-[13px]"
              />
            </label>
          ) : null}

          {kind === "static" ? (
            <label className="block">
              <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
                Static value
              </span>
              <Input
                name="staticValue"
                defaultValue={staticValueDefault(metric)}
                placeholder="42 or {&quot;tier&quot;:&quot;pro&quot;}"
                className="mt-1 font-mono text-[13px]"
              />
            </label>
          ) : null}

          {kind === "http" ? (
            <div className="space-y-3">
              <label className="block">
                <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
                  URL
                </span>
                <Input
                  name="httpUrl"
                  defaultValue={http.url}
                  placeholder="https://api.example.com/metrics"
                  className="mt-1 font-mono text-[13px]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
                  JSON path
                </span>
                <Input
                  name="httpPath"
                  defaultValue={http.path}
                  placeholder="data.mau"
                  className="mt-1 font-mono text-[13px]"
                />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
                    Header name (optional)
                  </span>
                  <Input
                    name="headerName"
                    defaultValue={http.headerName}
                    placeholder="Authorization"
                    className="mt-1 text-[13px]"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
                    Header value
                  </span>
                  <Input
                    name="headerValue"
                    defaultValue={http.headerValue}
                    placeholder="Bearer …"
                    className="mt-1 text-[13px]"
                  />
                </label>
              </div>
            </div>
          ) : null}
        </div>

        <div className="space-y-3 border-b border-[var(--console-line)] px-4 py-4">
          <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
            Hydration schedule
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
                Cron (optional)
              </span>
              <Input
                name="scheduleCron"
                defaultValue={metric?.scheduleCron ?? ""}
                placeholder="0 * * * *"
                className="mt-1 font-mono text-[13px]"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
                Timezone
              </span>
              <Input
                name="scheduleTimezone"
                defaultValue={metric?.scheduleTimezone ?? "UTC"}
                placeholder="UTC"
                className="mt-1 text-[13px]"
              />
            </label>
          </div>
          <p className="text-[12px] text-[var(--console-muted)]">
            Leave cron empty to hydrate only when you press Refresh. Minimum
            interval is 5 minutes.
          </p>
          <label className="flex items-center gap-2 text-[13px] text-[var(--console-ink)]">
            <input
              type="checkbox"
              name="enabled"
              value="1"
              defaultChecked={metric?.enabled ?? true}
              className="size-3.5 rounded border-[var(--console-line)]"
            />
            Enabled (included in agent prompts when a value exists)
          </label>
        </div>

        {state.error ? (
          <p className="border-b border-[var(--console-line)] px-4 py-2 text-[12px] text-red-600">
            {state.error}
          </p>
        ) : null}

        <div className="flex items-center justify-between gap-2 px-4 py-3">
          <Button type="submit" disabled={pending} className="h-8 px-3 text-[12px]">
            {pending ? "Saving…" : metric ? "Save fact" : "Create fact"}
          </Button>
          {metric ? (
            <button
              type="submit"
              formAction={deleteFactAction}
              formNoValidate
              className="inline-flex items-center gap-1 text-[12px] text-[var(--console-muted)] transition hover:text-red-600"
              onClick={(event) => {
                if (!confirm(`Delete “${metric.name}”?`)) event.preventDefault();
              }}
            >
              <Trash2 className="size-3.5" />
              Delete
            </button>
          ) : null}
        </div>
      </form>
    </div>
  );
}
