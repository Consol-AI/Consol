/**
 * Strip credentials from text before it is logged or stored (sync runs,
 * job errors, messages, fact provenance). Same idea as `redactSensitiveArg`
 * in coding-agents/sandbox, plus removal of the exact secrets we hold.
 */

const MASK = "***";

const SENSITIVE_PARAM =
  "access_token|refresh_token|id_token|token|api_key|apikey|key|client_secret|secret|password|code";

const PATTERNS: [RegExp, string | ((...args: string[]) => string)][] = [
  // Authorization: Bearer xyz / Basic xyz / token xyz
  [
    /\b(authorization\s*[:=]\s*)(?:(bearer|basic|token)\s+)?[^\s"',;]+/gi,
    (_m, prefix, scheme) => `${prefix}${scheme ? `${scheme} ` : ""}${MASK}`,
  ],
  [/\b(bearer)\s+[A-Za-z0-9\-._~+/]+=*/gi, `$1 ${MASK}`],
  // ?key=… &access_token=… (query strings and form bodies)
  [new RegExp(`([?&](?:${SENSITIVE_PARAM})=)[^&\\s"']+`, "gi"), `$1${MASK}`],
  // "access_token": "…" in JSON
  [
    new RegExp(`("(?:${SENSITIVE_PARAM})"\\s*:\\s*")[^"]*(")`, "gi"),
    `$1${MASK}$2`,
  ],
  // user:password@ in URLs
  [/(\/\/)[^/\s:@]+:[^/\s@]+@/g, `$1${MASK}:${MASK}@`],
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Redact known `secrets` verbatim, then generic credential shapes.
 * Secrets shorter than 6 characters are ignored (too likely to collide).
 */
export function redact(text: string, secrets: readonly string[] = []): string {
  let out = text;
  for (const secret of secrets) {
    const value = secret?.trim();
    if (!value || value.length < 6) continue;
    out = out.replace(new RegExp(escapeRegExp(value), "g"), MASK);
  }
  for (const [pattern, replacement] of PATTERNS) {
    out =
      typeof replacement === "string"
        ? out.replace(pattern, replacement)
        : out.replace(pattern, replacement as (...args: string[]) => string);
  }
  return out;
}
