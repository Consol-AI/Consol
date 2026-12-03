/**
 * Outbound HTTP requests for `stage.http` flow nodes.
 *
 * Config is plain strings from the editor. `{{inputKey}}` in the URL, headers,
 * and body is filled from the work item's start-form inputs (plus `title`).
 */

export const HTTP_METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
] as const;

export type HttpMethod = (typeof HTTP_METHODS)[number];

export type HttpRequestConfig = {
  method: HttpMethod;
  url: string;
  headersText: string;
  body: string;
};

export type HttpRequestResult = {
  ok: boolean;
  outcome: "success" | "failure";
  summary: string;
  status: number | null;
  statusText: string;
  responseBody: string;
  contentType: string | null;
};

const MAX_RESPONSE_CHARS = 8_000;
const DEFAULT_TIMEOUT_MS = 30_000;

const TEMPLATE = /\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g;

/** Replace `{{key}}` placeholders with values from the work item. */
export function renderHttpTemplate(
  source: string,
  vars: Record<string, string>,
): string {
  return source.replace(TEMPLATE, (_match, key: string) => {
    const value = vars[key];
    return value === undefined ? "" : value;
  });
}

export function normalizeHttpMethod(raw: unknown): HttpMethod {
  const value = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  return (HTTP_METHODS as readonly string[]).includes(value)
    ? (value as HttpMethod)
    : "GET";
}

/**
 * Headers from either JSON (`{"Authorization":"Bearer …"}`) or line form
 * (`Authorization: Bearer …`). Blank lines and `#` comments are ignored.
 */
export function parseHttpHeaders(raw: string): Record<string, string> {
  const text = raw.trim();
  if (!text) return {};
  if (text.startsWith("{")) {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Headers JSON must be an object of string values");
    }
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value !== "string") {
        throw new Error(`Header "${key}" must be a string`);
      }
      if (key.trim()) headers[key.trim()] = value;
    }
    return headers;
  }
  const headers: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const colon = trimmed.indexOf(":");
    if (colon <= 0) {
      throw new Error(`Invalid header line: ${trimmed}`);
    }
    const key = trimmed.slice(0, colon).trim();
    const value = trimmed.slice(colon + 1).trim();
    if (!key) throw new Error(`Invalid header line: ${trimmed}`);
    headers[key] = value;
  }
  return headers;
}

export function assertHttpUrl(raw: string): URL {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("URL is required");
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error("URL must be an absolute http(s) address");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("URL must use http or https");
  }
  return url;
}

function truncate(text: string, max = MAX_RESPONSE_CHARS): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n… truncated (${text.length} chars total)`;
}

function methodAllowsBody(method: HttpMethod): boolean {
  return method !== "GET" && method !== "HEAD";
}

export async function executeHttpRequest(input: {
  config: HttpRequestConfig;
  vars: Record<string, string>;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<HttpRequestResult> {
  const method = normalizeHttpMethod(input.config.method);
  const url = assertHttpUrl(
    renderHttpTemplate(input.config.url, input.vars),
  ).toString();
  let headers: Record<string, string>;
  try {
    headers = parseHttpHeaders(
      renderHttpTemplate(input.config.headersText, input.vars),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      outcome: "failure",
      summary: `HTTP request failed: ${message}`,
      status: null,
      statusText: "",
      responseBody: "",
      contentType: null,
    };
  }

  const bodyText = methodAllowsBody(method)
    ? renderHttpTemplate(input.config.body, input.vars)
    : "";

  const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  input.signal?.addEventListener("abort", onAbort);
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const fetchImpl = input.fetchImpl ?? fetch;
    const response = await fetchImpl(url, {
      method,
      headers,
      body: bodyText ? bodyText : undefined,
      signal: controller.signal,
      redirect: "follow",
    });
    const contentType = response.headers.get("content-type");
    const rawBody = method === "HEAD" ? "" : await response.text();
    const responseBody = truncate(rawBody);
    const ok = response.ok;
    const statusLine = `${response.status}${response.statusText ? ` ${response.statusText}` : ""}`;
    return {
      ok,
      outcome: ok ? "success" : "failure",
      summary: ok
        ? `HTTP ${method} ${url} → ${statusLine}`
        : `HTTP ${method} ${url} failed → ${statusLine}`,
      status: response.status,
      statusText: response.statusText,
      responseBody,
      contentType,
    };
  } catch (error) {
    const aborted = controller.signal.aborted;
    const message =
      aborted && input.signal?.aborted
        ? "cancelled"
        : aborted
          ? `timed out after ${timeoutMs}ms`
          : error instanceof Error
            ? error.message
            : String(error);
    return {
      ok: false,
      outcome: "failure",
      summary: `HTTP ${method} ${url} failed: ${message}`,
      status: null,
      statusText: "",
      responseBody: "",
      contentType: null,
    };
  } finally {
    clearTimeout(timer);
    input.signal?.removeEventListener("abort", onAbort);
  }
}
