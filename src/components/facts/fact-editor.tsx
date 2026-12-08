"use client";

import { useActionState, useState, type ReactNode } from "react";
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
import {
  DURATION_UNITS,
  editorTextFor,
  FACT_VALUE_TYPE_OPTIONS,
  isNumericValueType,
  parseTypedInput,
  type FactValueType,
} from "@/lib/facts/value-types";
import { cn } from "@/lib/utils";

const INITIAL: FactFormState = { error: null };

const LABEL = "text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]";
const SELECT =
  "mt-1 h-8 w-full rounded-lg border border-[var(--console-line)] bg-transparent px-2 text-[13px] text-[var(--console-ink)]";

const DECIMAL_TYPES = new Set<FactValueType>(["number", "ratio", "percent", "currency", "rank"]);

const PLACEHOLDERS: Record<FactValueType, string> = {
  count: "12450",
  number: "3.2",
  ratio: "0.0043 or 0.43%",
  percent: "42.5",
  currency: "12400.00",
  duration: "134",
  rank: "8.7",
  identifier: "sc-domain:example.com",
  text: "Pro plan",
  boolean: "",
  table:
    '{"columns":[{"key":"page","label":"Page","type":"identifier"},{"key":"clicks","label":"Clicks","type":"count"}],"rows":[{"page":"/","clicks":18}]}',
  json: '{"tier":"pro"}',
};

/** The value a fact currently holds for the editor (static: its config). */
function currentValue(metric: SemanticMetric | undefined, kind: FactSourceKind): unknown {
  if (!metric || metric.sourceKind !== kind) return undefined;
  if (kind === "static") return (metric.sourceConfig as { value?: unknown }).value;
  return metric.value;
}

/** A value input that matches the fact type, with inline validation. */
function TypedValueInput({
  name,
  label,
  type,
  options,
  initial,
}: {
  name: string;
  label: string;
  type: FactValueType;
  options: { trueLabel: string; falseLabel: string };
  initial: unknown;
}) {
  const [error, setError] = useState<string | null>(null);
  const defaultValue = editorTextFor(type, initial);
  const check = (raw: string) => {
    const parsed = parseTypedInput(type, raw);
    setError(parsed.ok ? null : parsed.error);
  };
  const common = {
    name,
    defaultValue,
    "aria-invalid": error ? true : undefined,
  };

  let control: ReactNode;
  if (type === "boolean") {
    control = (
      <select {...common} className={SELECT} onChange={(e) => check(e.target.value)}>
        <option value="">— No value —</option>
        <option value="true">{options.trueLabel || "Yes"}</option>
        <option value="false">{options.falseLabel || "No"}</option>
      </select>
    );
  } else if (type === "text" || type === "json" || type === "table") {
    control = (
      <Textarea
        {...common}
        placeholder={PLACEHOLDERS[type]}
        onBlur={(e) => check(e.target.value)}
        className={cn(
          "mt-1 text-[13px]",
          type === "text" ? "min-h-[72px]" : "min-h-[120px] font-mono text-[12px]",
        )}
      />
    );
  } else {
    control = (
      <Input
        {...common}
        inputMode={isNumericValueType(type) ? "decimal" : undefined}
        placeholder={PLACEHOLDERS[type]}
        onBlur={(e) => check(e.target.value)}
        className={cn("mt-1 text-[13px]", (isNumericValueType(type) || type === "identifier") && "font-mono")}
      />
    );
  }

  return (
    <label className="block">
      <span className={LABEL}>{label}</span>
      {control}
      {error ? (
        <span role="alert" className="mt-1 block text-[12px] text-red-600">
          {error}
        </span>
      ) : type === "table" ? (
        <span className="mt-1 block text-[11px] text-[var(--console-faint)]">
          JSON with 1–8 typed columns (the first is the row label) and up to 25 rows.
        </span>
      ) : null}
    </label>
  );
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
  // New facts must pick a type explicitly; existing ones start at theirs.
  const [valueType, setValueType] = useState<FactValueType | "">(
    metric?.valueType ?? "",
  );
  const sameType = Boolean(metric && valueType === metric.valueType);
  const opts = sameType ? metric!.valueOptions : {};
  const [boolLabels, setBoolLabels] = useState({
    trueLabel: metric?.valueOptions.trueLabel ?? "",
    falseLabel: metric?.valueOptions.falseLabel ?? "",
  });
  const http = httpDefaults(metric);
  const typeOption = FACT_VALUE_TYPE_OPTIONS.find((o) => o.type === valueType);
  const valueInput = (name: string, label: string, source: FactSourceKind) =>
    valueType ? (
      <TypedValueInput
        // Remount when the type changes so the control and default match it.
        key={`${source}:${valueType}`}
        name={name}
        label={label}
        type={valueType}
        options={boolLabels}
        initial={sameType ? currentValue(metric, source) : undefined}
      />
    ) : (
      <p className="text-[12px] text-[var(--console-muted)]">
        Choose a type above to enter a value.
      </p>
    );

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
                placeholder="users, clicks, ms… (counts and numbers)"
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
                    ? "bg-primary text-primary-foreground"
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

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className={LABEL}>Type</span>
              <select
                name="valueType"
                required
                value={valueType}
                onChange={(e) => setValueType(e.target.value as FactValueType | "")}
                className={SELECT}
              >
                <option value="" disabled>
                  Choose a type…
                </option>
                {FACT_VALUE_TYPE_OPTIONS.map((option) => (
                  <option key={option.type} value={option.type}>
                    {option.label}
                  </option>
                ))}
              </select>
              {typeOption ? (
                <span className="mt-1 block text-[11px] text-[var(--console-faint)]">
                  {typeOption.description}
                </span>
              ) : null}
            </label>

            {valueType === "currency" ? (
              <label className="block">
                <span className={LABEL}>Currency code</span>
                <Input
                  key="currency"
                  name="opt_currency"
                  defaultValue={opts.currency ?? ""}
                  placeholder="USD, ZAR, EUR…"
                  maxLength={3}
                  required
                  pattern="[A-Za-z]{3}"
                  className="mt-1 font-mono text-[13px] uppercase"
                />
              </label>
            ) : null}

            {valueType === "duration" ? (
              <label className="block">
                <span className={LABEL}>Duration unit</span>
                <select
                  key="durationUnit"
                  name="opt_durationUnit"
                  defaultValue={opts.durationUnit ?? "seconds"}
                  className={SELECT}
                >
                  {DURATION_UNITS.map((unit) => (
                    <option key={unit} value={unit}>
                      {unit}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            {valueType && DECIMAL_TYPES.has(valueType) ? (
              <label className="block">
                <span className={LABEL}>Decimals shown (optional)</span>
                <Input
                  key={`decimals:${valueType}`}
                  name="opt_decimals"
                  type="number"
                  min={0}
                  max={6}
                  step={1}
                  defaultValue={opts.decimals ?? ""}
                  placeholder={valueType === "rank" ? "1" : "2"}
                  className="mt-1 text-[13px]"
                />
              </label>
            ) : null}

            {valueType === "number" ? (
              <label className="block">
                <span className={LABEL}>Direction</span>
                <select
                  key="direction"
                  name="opt_direction"
                  defaultValue={opts.direction ?? "neutral"}
                  className={SELECT}
                >
                  <option value="neutral">Neutral</option>
                  <option value="higher_is_better">Higher is better</option>
                  <option value="lower_is_better">Lower is better</option>
                </select>
              </label>
            ) : null}

            {valueType === "boolean" ? (
              <>
                <label className="block">
                  <span className={LABEL}>Label for yes (optional)</span>
                  <Input
                    name="opt_trueLabel"
                    value={boolLabels.trueLabel}
                    onChange={(e) => setBoolLabels((l) => ({ ...l, trueLabel: e.target.value }))}
                    placeholder="Yes"
                    maxLength={40}
                    className="mt-1 text-[13px]"
                  />
                </label>
                <label className="block">
                  <span className={LABEL}>Label for no (optional)</span>
                  <Input
                    name="opt_falseLabel"
                    value={boolLabels.falseLabel}
                    onChange={(e) => setBoolLabels((l) => ({ ...l, falseLabel: e.target.value }))}
                    placeholder="No"
                    maxLength={40}
                    className="mt-1 text-[13px]"
                  />
                </label>
              </>
            ) : null}
          </div>

          {kind === "manual" ? valueInput("manualValue", "Value", "manual") : null}

          {kind === "static" ? valueInput("staticValue", "Static value", "static") : null}

          {kind === "http" && valueType ? (
            <p className="text-[12px] text-[var(--console-muted)]">
              The value at the JSON path must be a valid {typeOption?.label.toLowerCase()};
              otherwise the refresh is recorded as an error and the last good
              value is kept.
            </p>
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
