/**
 * Client-safe display helpers for model options (no provider SDK imports).
 */

/** Single separator for "label · ref" pairs, used on every model list. */
export function formatModelOptionLabel(option: {
  label: string;
  ref: string;
}): string {
  return `${option.label} · ${option.ref}`;
}
