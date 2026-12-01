"use client";

import type {
  ConfigField,
  NodeTypeSpec,
  ValidationIssue,
} from "@/lib/flows/graph/types";
import { cn } from "@/lib/utils";

const inputClass =
  "w-full rounded-md border border-[var(--console-line)] bg-white px-2.5 py-1.5 text-[12px] text-[var(--console-ink)] outline-none transition placeholder:text-[var(--console-faint)] focus:border-[var(--console-accent)] disabled:bg-[var(--console-panel)]";

function FieldControl({
  id,
  field,
  value,
  invalid,
  disabled,
  onChange,
}: {
  id: string;
  field: ConfigField;
  value: unknown;
  invalid: boolean;
  disabled: boolean;
  onChange: (value: unknown) => void;
}) {
  const className = cn(inputClass, invalid && "border-red-400");
  switch (field.kind) {
    case "string":
      return (
        <input
          id={id}
          className={className}
          value={typeof value === "string" ? value : ""}
          placeholder={field.placeholder}
          maxLength={field.maxLength}
          disabled={disabled}
          aria-invalid={invalid}
          onChange={(event) => onChange(event.target.value)}
        />
      );
    case "text":
      return (
        <textarea
          id={id}
          className={cn(className, "min-h-[88px] resize-y")}
          value={typeof value === "string" ? value : ""}
          placeholder={field.placeholder}
          maxLength={field.maxLength}
          disabled={disabled}
          aria-invalid={invalid}
          onChange={(event) => onChange(event.target.value)}
        />
      );
    case "select":
      return (
        <select
          id={id}
          className={className}
          value={typeof value === "string" ? value : ""}
          disabled={disabled}
          aria-invalid={invalid}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">Choose…</option>
          {field.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      );
    case "multiselect": {
      const selected = Array.isArray(value) ? (value as string[]) : [];
      return (
        <div className="flex flex-wrap gap-1.5">
          {field.options.map((option) => {
            const on = selected.includes(option.value);
            return (
              <button
                key={option.value}
                type="button"
                disabled={disabled}
                aria-pressed={on}
                onClick={() =>
                  onChange(
                    on
                      ? selected.filter((entry) => entry !== option.value)
                      : [...selected, option.value],
                  )
                }
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] ring-1 transition",
                  on
                    ? "bg-[var(--console-accent-soft)] text-[var(--console-accent)] ring-[var(--console-accent)]"
                    : "bg-white text-[var(--console-muted)] ring-[var(--console-line)]",
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      );
    }
    case "boolean":
      return (
        <input
          id={id}
          type="checkbox"
          className="size-4 accent-[var(--console-accent)]"
          checked={value === true}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
        />
      );
  }
}

/** Config form generated from a node type's field schema. */
export function NodeConfigForm({
  spec,
  config,
  issues,
  readOnly,
  onChange,
}: {
  spec: NodeTypeSpec;
  config: Record<string, unknown>;
  issues: ValidationIssue[];
  readOnly: boolean;
  onChange: (key: string, value: unknown) => void;
}) {
  if (spec.fields.length === 0) {
    return (
      <p className="text-[12px] text-[var(--console-muted)]">
        Nothing to configure.
      </p>
    );
  }
  return (
    <ConfigFieldsForm
      fields={spec.fields}
      values={config}
      issues={issues}
      readOnly={readOnly}
      onChange={onChange}
    />
  );
}

/** A form for any list of config fields (node config, flow settings). */
export function ConfigFieldsForm({
  fields,
  values,
  issues,
  readOnly,
  idPrefix = "cfg",
  onChange,
}: {
  fields: ConfigField[];
  values: Record<string, unknown>;
  issues: ValidationIssue[];
  readOnly: boolean;
  idPrefix?: string;
  onChange: (key: string, value: unknown) => void;
}) {
  return (
    <div className="space-y-3">
      {fields.map((field) => {
        const fieldIssues = issues.filter((issue) => issue.field === field.key);
        const inline = field.kind === "boolean";
        const id = `${idPrefix}-${field.key}`;
        return (
          <div
            key={field.key}
            className={cn(inline ? "flex items-center justify-between gap-3" : "space-y-1")}
          >
            <label
              htmlFor={id}
              className="block text-[12px] font-medium text-[var(--console-ink)]"
            >
              {field.label}
              {field.required ? (
                <span className="ml-1 text-[var(--console-accent)]">*</span>
              ) : null}
            </label>
            <FieldControl
              id={id}
              field={field}
              value={values[field.key]}
              invalid={fieldIssues.length > 0}
              disabled={readOnly}
              onChange={(value) => onChange(field.key, value)}
            />
            {field.description && !inline ? (
              <p className="text-[11px] text-[var(--console-faint)]">{field.description}</p>
            ) : null}
            {fieldIssues.map((issue) => (
              <p key={issue.message} className="text-[11px] text-red-600">
                {issue.code === "missing_value"
                  ? `${field.label} needs input`
                  : issue.message}
              </p>
            ))}
          </div>
        );
      })}
    </div>
  );
}
