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
  defaults: { scheduleCron, staleAfterMs, syncWindowDays, expectedDataLagDays },
  test(ctx),
  sync(ctx, { range, signal }),
  disconnect?(ctx),
  health?(ctx),
});
```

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
  labels the connected account. The redirect URI is
  `/api/connectors/<key>/oauth/callback`. You can override it with
  `<KEY>_OAUTH_REDIRECT_URI`. The state parameter is signed and tied to the
  connector, so a callback for a different connector is rejected.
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
- `sync()` must be read-only. Any write operation must call `ctx.assertWrite()`
  first. It throws `write_not_enabled` in read mode.

## Facts: keys, periods, aggregates only

`sync()` returns `ConnectorFactWrite[]`:

```ts
{ key: "acme_sessions_28d", name: "Sessions (28 days)", unit: "sessions",
  value: 12345, periodStart: "2026-11-06", periodEnd: "2026-12-03" }
```

- Keys must match `^[a-z][a-z0-9_]{0,63}$` and start with `factKeyPrefix`.
- `periodStart` and `periodEnd` are inclusive `YYYY-MM-DD` dates and are
  required. Forge cites them ("1,234 clicks, 2026-11-06 – 2026-12-03, Google
  Search Console").
- Values are scalars: number, string or boolean.
- **Write aggregates only, at most 25 per connection.** Every fact goes into
  Forge's prompt. The framework warns above 25 and refuses more than 100.
  Row-level data (e.g. top queries) doesn't belong in Facts.
- Facts are stored with `source_kind = 'connector'`, `connector_key`,
  `connection_id`, `period_start`/`period_end`, and provenance
  `{ source, connector, synced_at, period_start, period_end, run_id }`. The
  fact's run history keeps a time series.
- Connector Facts are read-only in the Facts UI. Clicking "Refresh" queues a
  sync of the connector.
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
  credential after a failing sync.
- `npm test` runs all of these.

## Walkthrough: building Google Search Console on the framework

1. Create `src/lib/connectors/adapters/search-console/` from the template, with
   `key: "search-console"`, so existing connections and the Google Cloud
   redirect URI keep working, and `factKeyPrefix: "gsc_"`.
2. Set `auth`:
   - `kind: "oauth2"`
   - Google authorize, token and revoke URLs
   - `clientEnv: { id: "GOOGLE_CLIENT_ID", secret: "GOOGLE_CLIENT_SECRET" }`
   - `scopes.read: ["openid", "email", "profile", "https://www.googleapis.com/auth/webmasters.readonly"]`
   - `authorizeParams: { access_type: "offline", prompt: "consent" }`
   - `describeAccount` reusing `fetchSearchConsoleUser`
3. Store the selected property in the connection's `config` (`setConnectionConfig`).
   If `sync()` runs before a property is chosen, it should throw
   `new ConnectorError("config")`.
4. Set `defaults`: `scheduleCron: "0 6 * * *"`, `staleAfterMs: 36h`,
   `syncWindowDays: 28`, `expectedDataLagDays: 3`.
5. In `sync()`, call `searchAnalytics.query` for the range and return a handful
   of aggregates, such as `gsc_clicks_28d`, `gsc_impressions_28d`, `gsc_ctr_28d`
   and `gsc_avg_position_28d`, each with the range as its period.
6. Add the adapter to `BUILT_IN_CONNECTORS`. Delete the dedicated
   `/api/connectors/search-console/oauth/*` routes and the
   `/app/connectors/search-console` page. The generic route serves the same
   callback URL, so nothing changes in Google Cloud.
