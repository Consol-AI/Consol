# Building connectors

Every Consol data connector follows one pattern. The connector framework in
`src/lib/connectors/` handles credentials, OAuth, scopes, scheduling, retries,
saving Facts, health, and Forge context. A connector only describes the
provider and turns its API responses into a few summary Facts.

Start by copying `src/lib/connectors/_template/`.

## Lifecycle

```
 connect ──► test() ──► credentials saved (encrypted) ──► schedule queued + first sync
                                                          │
           ┌──────────────── connector.sync job ◄─────────┘   (on demand / cron)
           ▼
   lock (one running sync per connection)
           │
   adapter.sync(ctx, range) ──► Facts written (source, period, run id)
           │                        │
           ▼                        ▼
   connector_sync_runs row   organization_connections: last_success_at, data_through,
                             last_error_code, consecutive_failures
                                    │
                                    ▼
                    deriveHealth(): connected | stale | error
                                    │
                                    ▼
              Forge prompt: "## Authoritative figures" + "## Data sources"

 disconnect ──► adapter.disconnect() + token revoke (best-effort)
            ──► queued syncs cancelled, credentials deleted, Facts kept and labelled
```

| Operation | Who implements it |
|---|---|
| connect | Framework: `/api/connectors/<key>/oauth/{start,callback}` for OAuth, or `connectApiKey()` for API keys, which runs `test()` before saving anything |
| test | Adapter `test(ctx)`: a cheap read-only call |
| sync | Adapter `sync(ctx, { range, signal })`: returns Facts |
| disconnect | Framework. Adapter `disconnect?(ctx)` is an optional provider hook |
| health | Framework (`deriveHealth`), from stored state. Adapter `health?(ctx)` is an optional live probe |

## The interface

See `src/lib/connectors/types.ts`. In short:

```ts
defineConnector({
  key: "acme",                 // URL segment and organization_connections.provider
  name: "Acme Analytics",      // shown to people and cited by Forge
  factKeyPrefix: "acme_",      // every fact key must start with this
  auth: { kind: "oauth2", ... } | { kind: "api_key", label: "API key" },
  defaults: { scheduleCron, staleAfterMs, syncWindowDays, windowOptions?, expectedDataLagDays },
  test(ctx),
  sync(ctx, { range, signal }),   // → { facts, dataThrough?, tags? }
  settings?: { describe(ctx), validate(ctx, input), reconcile?(ctx) },
  disconnect?(ctx),
  health?(ctx),
});
```

### Settings (per-connection config)

Connectors that need a choice from the user (a property, an account, a date
range) implement `settings`:

- `describe(ctx)` returns select fields with their options and current value.
  It may call the provider, e.g. to list properties.
- `validate(ctx, input)` gets the submitted form and returns the config to save,
  or throws `ConnectorError("config")`. Re-check values against the provider;
  never trust the submitted value.
- `reconcile(ctx)` (optional) runs after an OAuth (re)connect with the new token.
  Reconnecting keeps the saved config, so return a replacement config without
  values the new account can't use (e.g. a property it can't see), or `null`
  to keep it. Errors are ignored.

The generic connector page renders the form in `ConnectorStatusCard` and saves
it through `updateConnectorConfig()` (`updateConnectorConfigAction`). Saving
merges the result into `organization_connections.config`, turns on the default
schedule if the connection has none (e.g. rows from before the framework), and
queues a sync.

### Sync window

Each sync covers `syncWindowDays`, ending `expectedDataLagDays` ago. If the
adapter lists `windowOptions` (e.g. `[7, 28, 90]`), a connection can pick one
of them as `config.windowDays`. Any other value falls back to `syncWindowDays`.

`ctx` gives the adapter:

- `organizationId`
- `config` (per-connection settings, e.g. the selected property)
- `accessMode`
- `getAccessToken()` (refreshed automatically; returns the key for API-key connectors)
- `fetch` (bound to the job's abort signal)
- `signal`
- `assertWrite()`

**Adapters never see refresh tokens and never write to the database.**

When the adapter is ready, register it by adding it to `BUILT_IN_CONNECTORS` in
`src/lib/connectors/adapters/index.ts`. The generic page `/app/connectors/<key>`
(using `ConnectorStatusCard`) and the generic OAuth routes then work without
further changes.

## OAuth or API key?

- **OAuth 2.0** (`kind: "oauth2"`): use it when the provider supports it. List
  `authorizeUrl`, `tokenUrl`, an optional `revokeUrl`, the env var names for the
  client id and secret (`clientEnv`), `scopes`, and `describeAccount()`, which
  labels the connected account. **Every connector shares one redirect URI,**
  `/api/connectors/oauth/callback`: register it once per environment at each
  provider (one Google OAuth client covers every Google connector), and a new
  connector needs no provider-side change. The callback reads the connector
  from the state parameter, which is signed and tied to the connector, so a
  forged or swapped state is rejected. Override the shared URL with
  `CONNECTOR_OAUTH_REDIRECT_URI`, or pin one connector with
  `<KEY>_OAUTH_REDIRECT_URI`. The old per-connector URLs
  (`/api/connectors/<key>/oauth/callback`) still work, so a connect that
  started there, or is pinned there, completes.
- **API key** (`kind: "api_key"`): the key is typed into a password field,
  checked with `test()`, encrypted, and never shown again. The UI only says
  that the key was saved.

Both kinds save credentials through `src/lib/connectors/credentials.ts`, which
encrypts them with `encryptSecret` (AES-256-GCM, `CONNECTOR_TOKEN_SECRET`).
Don't store credentials anywhere else.

## Read vs write scopes

- `scopes.read` is the only set requested by default. New connections have
  `access_mode = 'read'`.
- `scopes.write` is requested only after someone confirms the write-access
  step, which names the extra scopes. That records `write_enabled_by` and
  `write_enabled_at` and re-runs OAuth with read and write scopes.
- `include_granted_scopes` is always removed, so a connection gets exactly what
  it asked for. If a provider grants a write scope to a read-mode connection,
  the callback revokes the token and saves nothing. Other extra scopes are left
  out of the stored scope, and the user sees a warning.
- Before each sync, the framework checks the stored scope. A connection holding
  scopes the connector doesn't request (e.g. a grant made before the framework)
  fails with `auth` ("Reconnect required"), so the user reconnects with exactly
  the requested scopes.
- `sync()` must be read-only. Any write operation must call `ctx.assertWrite()`
  first. It throws `write_not_enabled` in read mode.

## Facts: keys, periods, aggregates only

`sync()` returns `ConnectorFactWrite[]`:

```ts
{ key: "acme_sessions_28d", name: "Sessions (28 days)", unit: "sessions",
  valueType: "count", value: 12345,
  periodStart: "2026-11-06", periodEnd: "2026-12-03" }
```

- Keys must match `^[a-z][a-z0-9_]{0,63}$` and start with `factKeyPrefix`.
- `periodStart` and `periodEnd` are inclusive `YYYY-MM-DD` dates and are
  required. Forge cites them ("1,234 clicks, 2026-11-06 – 2026-12-03, Google
  Search Console").
- **`valueType` is required** and decides how the value is validated, shown
  and written into the prompt (`src/lib/facts/value-types.ts`):

  | `valueType` | Value | Use for |
  |---|---|---|
  | `count` | integer ≥ 0 | clicks, sessions, users |
  | `number` | finite number | anything else numeric (options: `decimals`, `direction`) |
  | `ratio` | 0–1 | CTR, engagement/bounce rate (shown as %) |
  | `percent` | already 0–100 | |
  | `currency` | number (`valueOptions.currency` required, ISO 4217) | revenue |
  | `duration` | number ≥ 0 (`valueOptions.durationUnit`, default seconds) | avg. session duration |
  | `rank` | ≥ 1, lower is better | average position |
  | `identifier` | one-line string | the property / account read |
  | `text` | string ≤ 4000 | |
  | `boolean` | true / false | |
  | `table` | `{ columns, rows, sortedBy?, complete? }` | top-N breakdowns |

  A value that breaks its type's rules fails the sync (an adapter bug).
- **Breakdowns are one `table` fact**, not one fact per row: 1–8 typed columns
  (the first is the `identifier`/`text` label), at most 25 rows, numbers
  stored exactly as reported, missing metrics as `null`. Pass `valueText` with
  a compact `"; "`-joined line for the prompt (e.g. `formatTopList` in the
  Search Console adapter); otherwise one is generated from the rows.
- **Write aggregates only, at most 25 per connection.** Every fact goes into
  Forge's prompt. The framework warns above 25 and refuses more than 100.
- Facts are stored with `source_kind = 'connector'`, `connector_key`,
  `connection_id`, `period_start`/`period_end`, and provenance
  `{ source, connector, synced_at, period_start, period_end, run_id }`. The
  fact's run history keeps a time series.
- `sync()` can also return `tags` (e.g. `{ property, window_days }`), which are
  added to every fact's provenance. Keys must match `^[a-z_]{1,32}$`, values
  are capped at 200 characters and redacted, and tags can't replace the keys
  above.
- Connector Facts are read-only in the Facts UI, grouped under the
  connector's name. Its "Sync now" button queues a sync of the connector.
- The framework never overwrites a fact whose key belongs to a hand-made fact
  or another connector. It records a `config` error instead.

## Errors and retries

Throw `ConnectorError`. You can also call `connectorErrorFromResponse(response)`,
which maps 401/403 to `auth`, 429 to `rate_limited` (using `Retry-After`), and
5xx/408 to `transient`. Anything else that is thrown counts as `permanent`,
except network failures and timeouts, which count as `transient`.

| Code | Behaviour | Shown to people and Forge |
|---|---|---|
| `transient` | Retried with the queue's exponential backoff, up to 3 attempts | "Provider unavailable; retrying" / "…retried 3×" |
| `rate_limited` | Re-queued after `retryAfterMs`, at most 3 waits | "Provider rate-limited us; retrying at …" |
| `auth` | Recorded once, no retry. Health becomes `error` | "Reconnect required" |
| `config` | Recorded once, no retry. Health becomes `error` | "Connector needs setup (e.g. choose a property)" |
| `permanent` | Recorded once, no retry | "Unexpected error (ref csr_…)" |

The text shown to people and Forge is always fixed wording, never raw provider
text. The internal `detail` goes through `redact()` before it is stored in
`connector_sync_runs.error`.

A token refresh that fails with `invalid_grant` or 401 is an `auth` error. The
framework never falls back to an expired token.

## Staleness and health

`deriveHealth(connection, adapter, now)` returns one of these states:

- `not_connected`
- `error`: the last code is `auth` or `config`, or there have been 3 or more
  failed syncs in a row
- `stale`: never synced successfully, or the last *successful* sync is older
  than `defaults.staleAfterMs`
- `connected`: anything else

Set `staleAfterMs` to about 1.5× the schedule interval. For a daily sync, use 36h.

Staleness is measured from the last successful sync, not from the provider's
data date. Use `expectedDataLagDays` for providers that report late (Search
Console runs 2–3 days behind). The sync range then ends that many days ago,
and `dataThrough` reports the lag without the connector counting as stale.

Forge gets a `## Data sources` section, for example:

> - Google Search Console — stale: last successful sync 3 days ago (2026-12-04 06:02 UTC); data through 2026-12-02. Error: Reconnect required.

Forge is told to state the data's age whenever it cites a stale or failing source.

## Scheduling

- Each connection has `schedule_cron` and `schedule_timezone`. They default to
  the adapter's values, use the same validation as fact schedules (5 fields, at
  most every 5 minutes), and can be edited on the connector page.
- Scheduled syncs use dedupe key `connector-schedule:<id>` and re-queue
  themselves for the next occurrence. "Sync now" uses `connector-sync:<id>`,
  so a queued scheduled job never blocks it.
- Only one sync runs per connection at a time. This is enforced by a partial
  unique index on `connector_sync_runs`. A run that overlaps is skipped.
- When the worker starts, it re-queues any missing schedule jobs
  (`reconcileConnectorSchedules`).

## Secret-handling checklist

- [ ] Credentials go only through `saveConnectorCredentials`, which handles
      both OAuth and API keys and encrypts them.
- [ ] Get the token from `ctx.getAccessToken()` each time. Never cache it on
      module state.
- [ ] Never put a token in a `ConnectorError` `safeMessage`, a fact value, a
      name or a description.
- [ ] Never log raw responses that may echo credentials.
- [ ] Error text returned from `test()` must be fixed wording.
- [ ] Never return the encrypted columns from a page, action or prompt. Use
      `ConnectorConnection` (no secrets) or `ConnectorHealth`.
- [ ] API keys use password inputs and are never echoed back.

## Testing

- Unit-test the adapter with `fakeFetch` and `fakeContext` from
  `src/lib/connectors/testing.ts`. See `_template/adapter.test.ts`. Tests must
  never call the real provider.
- Check your facts with `validateConnectorFacts(adapter, result.facts)`.
- `src/lib/connectors/connectors.pglite.test.ts` exercises the framework end to
  end with a fake connector: connect, test, sync, health and disconnect;
  retries; overlapping runs; and a leak test that checks no table contains the
  credential after a failing sync. It also runs Search Console end to end
  (settings, on-demand and scheduled sync, tagged facts, health errors, leaks).
- `npm test` runs all of these.

## Example: Google Search Console

`src/lib/connectors/adapters/search-console/` is the reference adapter:

- **Identity:** `key: "search-console"` (so existing rows and the
  `/app/connectors/search-console` URL keep working) and `factKeyPrefix: "gsc_"`.
  Its old callback, `/api/connectors/search-console/oauth/callback`, still
  works; set `SEARCH_CONSOLE_OAUTH_REDIRECT_URI` to it to keep using it.
- **Auth:** Google OAuth with **only**
  `https://www.googleapis.com/auth/webmasters.readonly`, with no sign-in scopes
  and no write scopes. `authorizeParams` is `{ access_type: "offline", prompt: "consent" }`.
  Without identity scopes there's no email address, so `describeAccount` labels
  the account from `sites.list` ("Google account · 3 Search Console
  properties"). Grants from before the framework included `openid email profile`,
  so the stored-scope check asks those users to reconnect.
- **Settings:** a property (verified entries from `sites.list`) and a window
  of 7, 28 or 90 days (`windowOptions`). Saving re-checks the property against
  the live list.
- **Defaults:** daily at 06:00 UTC, stale after 36h, 28-day window, 3-day lag.
- **Sync** (read-only):
  1. Checks the property against `sites.list`.
  2. Runs one dimensionless `searchAnalytics.query` for the totals.
  3. Runs paged `query` and `page` dimension queries (`rowLimit`/`startRow`,
     stopping on a short page or after `MAX_PAGES`).
  4. Uses `dataState: "final"` for every query.
- **Facts** (`{w}` = `7d`/`28d`/`90d`): `gsc_property`, `gsc_clicks_{w}`,
  `gsc_impressions_{w}`, `gsc_ctr_{w}`, `gsc_avg_position_{w}`,
  `gsc_queries_count_{w}`, `gsc_pages_count_{w}`, `gsc_top_queries_{w}` and
  `gsc_top_pages_{w}` (top 10 by clicks). Tags are
  `{ property, window_days }`.
- **No invented values:**
  - Totals come from the API, never summed rows.
  - CTR and position are left out when impressions are 0.
  - Counts are left out when paging hits the cap.
  - A malformed row fails the sync.
- **Errors:**
  - 401, or a failed refresh: `auth` ("Reconnect required").
  - No property chosen: `config` ("Choose a Search Console property").
  - Property missing from `sites.list`, or a 403 on the query: `config` ("No
    access to the selected property").
  - 429 and 5xx: retried.

## Example: Google Analytics (GA4)

`src/lib/connectors/adapters/google-analytics/` follows the same shape:

- **Identity:** `key: "google-analytics"`, `factKeyPrefix: "ga4_"`.
- **Auth:** the same Google OAuth client (`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`)
  with **only** `https://www.googleapis.com/auth/analytics.readonly`. It uses
  the shared redirect URI, so the client needs no extra URI. Enable the Google
  Analytics Admin API and Data API in the Cloud project.
- **Settings:** a GA4 property (from Admin API `accountSummaries.list`) and a
  window of 7, 28 or 90 days. Saving re-checks the property against the live list.
- **Defaults:** daily at 06:00 UTC, stale after 36h, 28-day window, 2-day lag
  (GA4 finishes processing within 24–48h).
- **Sync** (read-only): four Data API `runReport` calls: dimensionless totals,
  channel groups (all), and the top 10 landing pages and source / medium pairs.
- **Facts** (`{w}` = `7d`/`28d`/`90d`): `ga4_property`, `ga4_sessions_{w}`,
  `ga4_users_{w}`, `ga4_new_users_{w}`, `ga4_pageviews_{w}`,
  `ga4_engaged_sessions_{w}`, `ga4_key_events_{w}`, `ga4_engagement_rate_{w}`,
  `ga4_bounce_rate_{w}`, `ga4_avg_session_duration_{w}`,
  `ga4_organic_sessions_{w}`, `ga4_top_channels_{w}`,
  `ga4_top_landing_pages_{w}` and `ga4_top_sources_{w}`. Tags are
  `{ property, window_days, time_zone }`, plus `sampled`/`thresholded` when GA
  reports either.
- **No invented values:** totals come from the dimensionless report (users are
  de-duplicated by GA, so they're never summed); rates and duration are left
  out when there were no sessions; organic sessions are left out if the
  channel breakdown was truncated; a non-numeric metric fails the sync.
- **Errors:** each cause has its own message, and `detail` holds the HTTP status
  plus an allowlisted Google reason code (never provider text):
  - 403 `SERVICE_DISABLED` on either API → `config` ("The Google Analytics
    Data/Admin API isn't enabled in your Google Cloud project…"). Fix: enable it
    in the Cloud project that owns `GOOGLE_CLIENT_ID`.
  - 403 `ACCESS_TOKEN_SCOPE_INSUFFICIENT` → `auth` (reconnect).
  - Property missing from `accountSummaries` → `config` ("The connected Google
    account can't see this property…"). Fix: give the Google user who clicked
    Connect Viewer in GA4 Property Access Management. There is no service
    account; the connecting user is the identity GA4 sees.
  - Other 403 on `runReport` → `config` ("Google refused the report…"); 404 →
    `config` ("This Google Analytics property no longer exists…"); a malformed
    saved ID → `config` ("The saved property ID is invalid…").
  - Other 401/403 on `accountSummaries` → `auth`; no property → `config`;
    429 and 5xx are retried.
- **Reconnect:** after OAuth, `settings.reconcile` drops a saved property the
  newly connected account can't see, so the connector asks for a property again.
