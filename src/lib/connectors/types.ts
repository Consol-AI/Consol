/**
 * The standard connector contract. Every data connector (Search Console,
 * analytics, CRMs, …) implements `ConnectorAdapter`; the framework owns
 * credentials, scheduling, retries, fact writes and health.
 *
 * See docs/connectors.md for the developer guide.
 */
import type { ConnectorErrorCode } from "@/lib/connectors/errors";
import type {
  FactTable,
  FactValueOptions,
  FactValueType,
} from "@/lib/facts/value-types";

export type { ConnectorErrorCode } from "@/lib/connectors/errors";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** `read` is the default; `readwrite` needs an explicit, recorded opt-in. */
export type ConnectorAccessMode = "read" | "readwrite";

export type ConnectorAuthKind = "oauth2" | "api_key";

export type SyncTrigger = "manual" | "schedule" | "connect";

/** Inclusive date range, `YYYY-MM-DD` (UTC). */
export type SyncRange = { start: string; end: string };

export type ConnectorAccount = {
  id: string;
  label: string;
  avatarUrl?: string;
};

export type OAuthTokenResponse = {
  access_token: string;
  token_type?: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  id_token?: string;
};

export type OAuth2AuthSpec = {
  kind: "oauth2";
  authorizeUrl: string;
  tokenUrl: string;
  /** Optional RFC 7009 revoke endpoint, called best-effort on disconnect. */
  revokeUrl?: string;
  /** Env var names holding the OAuth client id/secret. */
  clientEnv: { id: string; secret: string };
  /**
   * `read` is always requested. `write` is requested only after the
   * workspace explicitly opts in (access_mode = readwrite).
   */
  scopes: { read: string[]; write?: string[] };
  /** Extra authorize params (e.g. `access_type=offline`). */
  authorizeParams?: Record<string, string>;
  /** Resolve the connected account label right after the code exchange. */
  describeAccount(input: {
    accessToken: string;
    token: OAuthTokenResponse;
    fetch: FetchLike;
  }): Promise<ConnectorAccount>;
};

export type ApiKeyAuthSpec = {
  kind: "api_key";
  /** Field label, e.g. "API key". */
  label: string;
  /** Where to find the key, shown under the field. */
  help?: string;
  /** Whether the provider's key can write (enables the write opt-in). */
  supportsWrite?: boolean;
};

export type ConnectorDefaults = {
  /** 5-field cron for scheduled syncs (validated like fact schedules). */
  scheduleCron: string;
  scheduleTimezone?: string;
  /** Health turns `stale` when the last successful sync is older than this. */
  staleAfterMs: number;
  /** How many days each sync asks the provider for. */
  syncWindowDays: number;
  /**
   * Window lengths a connection may choose instead (saved as
   * `config.windowDays` through the settings form). Anything else falls back
   * to `syncWindowDays`.
   */
  windowOptions?: number[];
  /**
   * Provider reporting lag (e.g. Search Console ≈ 2–3 days). The sync range
   * ends this many days before today; the lag is reported, never "stale".
   */
  expectedDataLagDays?: number;
};

/** What an adapter can touch. Adapters never see refresh tokens or the DB. */
export type ConnectorContext = {
  organizationId: string;
  connectionId: string;
  connectorKey: string;
  /** Per-connection settings (e.g. the selected property). */
  config: Record<string, unknown>;
  accessMode: ConnectorAccessMode;
  /** Current access token (OAuth, auto-refreshed) or the API key. */
  getAccessToken(): Promise<string>;
  fetch: FetchLike;
  signal: AbortSignal;
  /** Throws `write_not_enabled` unless the connection opted into writes. */
  assertWrite(): void;
};

/**
 * One aggregate value to store as a Fact. Keep these few and summary-level
 * (≤ 25 per connection): every fact is placed in Forge's prompt.
 */
export type ConnectorFactWrite = {
  /** Must start with the adapter's `factKeyPrefix`, e.g. `gsc_clicks_last_28d`. */
  key: string;
  name: string;
  description?: string;
  unit?: string;
  /**
   * What kind of data `value` is. The sync fails if the value breaks the
   * type's rules (see src/lib/facts/value-types.ts).
   */
  valueType: FactValueType;
  valueOptions?: FactValueOptions;
  /** A scalar, or a `FactTable` for `valueType: "table"` breakdowns. */
  value: number | string | boolean | FactTable;
  /**
   * Prompt text to store instead of the generated one, e.g. a table's
   * `"; "`-joined line. Optional.
   */
  valueText?: string;
  /** Inclusive period the value covers (`YYYY-MM-DD`). */
  periodStart: string;
  periodEnd: string;
  /** When the provider computed it; defaults to the sync time. */
  asOf?: string;
};

export type ConnectorSyncResult = {
  facts: ConnectorFactWrite[];
  /** Last day the provider had complete data for; defaults to range.end. */
  dataThrough?: string;
  /**
   * Extra provenance added to every fact from this run (e.g. the property).
   * Keys match `^[a-z_]{1,32}$`, values are capped at 200 characters and
   * redacted, and they can't replace the framework's own provenance keys.
   */
  tags?: Record<string, string>;
};

/** One field in a connector's settings form (e.g. the selected property). */
export type ConnectorSettingField = {
  name: string;
  label: string;
  help?: string;
  kind: "select";
  options: { value: string; label: string }[];
  /** Currently saved value ("" when unset). */
  value: string;
  required?: boolean;
};

/**
 * Optional per-connection settings. `describe` builds the form (it may call
 * the provider, e.g. to list properties); `validate` turns the submitted
 * form into the config to save, or throws `ConnectorError("config")`.
 */
export type ConnectorSettingsSpec = {
  describe(ctx: ConnectorContext): Promise<ConnectorSettingField[]>;
  validate(
    ctx: ConnectorContext,
    input: Record<string, string>,
  ): Promise<Record<string, unknown>>;
  /**
   * Optional: called after an OAuth (re)connect with the new token and the
   * saved config. Return a replacement config (e.g. without a property the
   * new account can't see) or null to keep it. Best-effort: errors are
   * ignored and the saved config is kept.
   */
  reconcile?(ctx: ConnectorContext): Promise<Record<string, unknown> | null>;
};

export type ConnectorTestResult =
  | { ok: true; account?: ConnectorAccount }
  | { ok: false; error: { code: ConnectorErrorCode; message: string } };

export type ConnectorAdapter = {
  /** Stable id, also the `organization_connections.provider` value. */
  key: string;
  name: string;
  description?: string;
  /** Fact key prefix this connector owns, e.g. `gsc_`. */
  factKeyPrefix: string;
  auth: OAuth2AuthSpec | ApiKeyAuthSpec;
  defaults: ConnectorDefaults;
  /** Cheap read-only call proving the credentials work. */
  test(ctx: ConnectorContext): Promise<ConnectorTestResult>;
  /** Read data for `range` and return summary facts. Must be read-only. */
  sync(
    ctx: ConnectorContext,
    request: { range: SyncRange; signal: AbortSignal },
  ): Promise<ConnectorSyncResult>;
  /** Per-connection settings form (property, window, …). */
  settings?: ConnectorSettingsSpec;
  /** Provider-side cleanup on disconnect (best-effort; errors are ignored). */
  disconnect?(ctx: ConnectorContext): Promise<void>;
  /** Optional live probe merged into the stored-state health. */
  health?(ctx: ConnectorContext): Promise<Partial<ConnectorHealth>>;
};

export type ConnectorHealthState =
  | "not_connected"
  | "connected"
  | "stale"
  | "error";

export type ConnectorHealth = {
  key: string;
  name: string;
  state: ConnectorHealthState;
  /** A sync run is in progress. */
  syncing: boolean;
  authKind: ConnectorAuthKind;
  accessMode: ConnectorAccessMode;
  account: string;
  lastSyncAt: string | null;
  lastSuccessAt: string | null;
  /** Last day of provider data (`YYYY-MM-DD`). */
  dataThrough: string | null;
  /** "3 days" — age of the last successful sync, null if never. */
  ageText: string | null;
  nextSyncAt: string | null;
  scheduleCron: string | null;
  consecutiveFailures: number;
  error: { code: ConnectorErrorCode; message: string } | null;
};
