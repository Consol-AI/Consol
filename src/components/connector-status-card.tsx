import {
  connectApiKeyAction,
  disconnectConnectorAction,
  setConnectorAccessModeAction,
  syncConnectorAction,
  updateConnectorConfigAction,
  updateConnectorScheduleAction,
} from "@/app/connector-actions";
import type { ConnectorSyncRun } from "@/lib/connectors/sync";
import type { ConnectorHealth, ConnectorSettingField } from "@/lib/connectors/types";

/** Adapter settings form state: fields, a fixed-wording load error, or none. */
export type ConnectorSettingsState =
  | { ok: true; fields: ConnectorSettingField[] }
  | { ok: false; error: string }
  | null;

const STATE_LABEL: Record<ConnectorHealth["state"], string> = {
  not_connected: "Not connected",
  connected: "Connected",
  stale: "Stale",
  error: "Error",
};

const STATE_TONE: Record<ConnectorHealth["state"], string> = {
  not_connected: "bg-[var(--console-panel)] text-[var(--console-muted)]",
  connected: "bg-emerald-50 text-emerald-700",
  stale: "bg-amber-50 text-amber-700",
  error: "bg-red-50 text-red-700",
};

/** Fixed messages for `?error=` codes; unknown codes get a generic line. */
const ERROR_TEXT: Record<string, string> = {
  oauth_not_configured: "OAuth isn't configured on this server.",
  forbidden: "You don't have access to this workspace.",
  access_denied: "Access was not granted.",
  state_mismatch: "The sign-in link expired or was for a different connector. Try again.",
  missing_code: "The provider didn't return an authorization code. Try again.",
  unexpected_write_scopes:
    "The provider granted write access we didn't ask for, so nothing was saved.",
  write_not_confirmed: "Confirm write access before enabling it.",
  not_connected: "Connect this source first.",
  auth: "Reconnect required.",
  test_failed: "The connection test failed, so nothing was saved.",
  invalid_schedule: "That schedule isn't valid.",
  invalid_settings:
    "Those settings couldn't be saved. Choose a property this account can read and one of the listed date ranges.",
};

function time(iso: string | null): string {
  return iso ? `${iso.slice(0, 16).replace("T", " ")} UTC` : "—";
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 py-1 text-[12px]">
      <span className="text-[var(--console-faint)]">{label}</span>
      <span className="text-right text-[var(--console-ink)]">{value}</span>
    </div>
  );
}

const button =
  "rounded-md bg-[var(--console-panel)] px-3 py-1.5 text-[12px] font-medium text-[var(--console-ink)] ring-1 ring-[var(--console-line)] transition hover:ring-[var(--console-accent)]";

/**
 * Standard status card for framework connectors: health, last sync, data
 * age, schedule, access mode, and connect / sync / disconnect controls.
 * Never receives or renders a credential.
 */
export function ConnectorStatusCard({
  health,
  apiKeyLabel,
  apiKeyHelp,
  writeScopes,
  supportsWrite,
  runs,
  timezone,
  settings = null,
  query,
}: {
  health: ConnectorHealth;
  /** Set for API-key connectors. */
  apiKeyLabel?: string;
  apiKeyHelp?: string;
  /** Extra scopes write access would add (named in the confirmation). */
  writeScopes: string[];
  supportsWrite: boolean;
  runs: ConnectorSyncRun[];
  timezone: string;
  /** Adapter settings (e.g. property and date range), when it has any. */
  settings?: ConnectorSettingsState;
  /** Only fixed codes are rendered; free text from the URL never is. */
  query: {
    error?: string;
    connected?: string;
    synced?: string;
    saved?: string;
    warning?: string;
  };
}) {
  const connected = health.state !== "not_connected";
  const error = query.error ? (ERROR_TEXT[query.error] ?? "Something went wrong.") : null;

  return (
    <section className="space-y-4 rounded-xl bg-[var(--console-surface)] px-4 py-4 shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[13px] font-semibold text-[var(--console-ink)]">Status</h2>
        <span
          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATE_TONE[health.state]}`}
        >
          {STATE_LABEL[health.state]}
          {health.syncing ? " · syncing" : ""}
        </span>
      </div>

      {error ? (
        <p className="text-[12px] text-red-700">{error}</p>
      ) : null}
      {query.connected ? (
        <p className="text-[12px] text-[var(--console-muted)]">
          Connected. The first sync is queued.
        </p>
      ) : null}
      {query.synced ? (
        <p className="text-[12px] text-[var(--console-muted)]">Sync queued.</p>
      ) : null}
      {query.saved === "settings" ? (
        <p className="text-[12px] text-[var(--console-muted)]">
          Settings saved. A sync is queued.
        </p>
      ) : null}
      {query.warning === "extra_scopes_ignored" ? (
        <p className="text-[12px] text-amber-700">
          The provider granted extra scopes; Consol stored only the ones it asked for.
        </p>
      ) : null}

      {connected ? (
        <div className="divide-y divide-[var(--console-line)]">
          <Row label="Account" value={health.account || "—"} />
          <Row label="Access" value={health.accessMode === "readwrite" ? "Read & write" : "Read-only"} />
          <Row
            label="Last successful sync"
            value={
              health.lastSuccessAt
                ? `${time(health.lastSuccessAt)} (${health.ageText} ago)`
                : "Never"
            }
          />
          <Row label="Last sync attempt" value={time(health.lastSyncAt)} />
          <Row label="Data through" value={health.dataThrough ?? "—"} />
          <Row label="Next sync" value={time(health.nextSyncAt)} />
          {health.error ? <Row label="Last error" value={health.error.message} /> : null}
        </div>
      ) : null}

      {connected && settings && !settings.ok ? (
        <p className="text-[12px] text-red-700">Settings unavailable: {settings.error}</p>
      ) : null}

      {connected && settings?.ok ? (
        <form
          action={updateConnectorConfigAction}
          className="space-y-2 border-t border-[var(--console-line)] pt-3"
        >
          <input type="hidden" name="connector" value={health.key} />
          <h3 className="text-[12px] font-semibold text-[var(--console-ink)]">Settings</h3>
          {settings.fields.map((field) => (
            <label key={field.name} className="block text-[12px] text-[var(--console-muted)]">
              {field.label}
              <select
                name={`setting:${field.name}`}
                defaultValue={field.value}
                required={field.required}
                className="mt-1 block w-full rounded-md bg-[var(--console-panel)] px-2 py-1.5 text-[12px] text-[var(--console-ink)] ring-1 ring-[var(--console-line)]"
              >
                {field.value === "" ? (
                  <option value="" disabled>
                    Choose…
                  </option>
                ) : null}
                {field.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              {field.help ? (
                <span className="mt-1 block text-[11px] text-[var(--console-faint)]">
                  {field.help}
                </span>
              ) : null}
            </label>
          ))}
          <button type="submit" className={button}>
            Save settings
          </button>
        </form>
      ) : null}

      {!connected && apiKeyLabel ? (
        <form action={connectApiKeyAction} className="space-y-2">
          <input type="hidden" name="connector" value={health.key} />
          <label className="block text-[12px] font-medium text-[var(--console-ink)]">
            {apiKeyLabel}
            <input
              type="password"
              name="secret"
              autoComplete="off"
              required
              className="mt-1 block w-full rounded-md bg-[var(--console-panel)] px-2 py-1.5 font-mono text-[12px] ring-1 ring-[var(--console-line)]"
            />
          </label>
          {apiKeyHelp ? (
            <p className="text-[11px] text-[var(--console-faint)]">{apiKeyHelp}</p>
          ) : null}
          <button type="submit" className={button}>
            Test &amp; connect
          </button>
        </form>
      ) : null}

      {!connected && !apiKeyLabel ? (
        <a href={`/api/connectors/${health.key}/oauth/start`} className={button}>
          Connect (read-only)
        </a>
      ) : null}

      {connected ? (
        <div className="flex flex-wrap gap-2">
          <form action={syncConnectorAction}>
            <input type="hidden" name="connector" value={health.key} />
            <button type="submit" className={button}>
              Sync now
            </button>
          </form>
          {health.state === "error" && health.error?.code === "auth" && !apiKeyLabel ? (
            <a href={`/api/connectors/${health.key}/oauth/start`} className={button}>
              Reconnect
            </a>
          ) : null}
          <form action={disconnectConnectorAction}>
            <input type="hidden" name="connector" value={health.key} />
            <button type="submit" className={button}>
              Disconnect
            </button>
          </form>
        </div>
      ) : null}

      {connected ? (
        <form action={updateConnectorScheduleAction} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="connector" value={health.key} />
          <label className="text-[12px] text-[var(--console-muted)]">
            Schedule (cron)
            <input
              name="scheduleCron"
              defaultValue={health.scheduleCron ?? ""}
              className="mt-1 block w-40 rounded-md bg-[var(--console-panel)] px-2 py-1 font-mono text-[12px] ring-1 ring-[var(--console-line)]"
            />
          </label>
          <label className="text-[12px] text-[var(--console-muted)]">
            Timezone
            <input
              name="scheduleTimezone"
              defaultValue={timezone}
              className="mt-1 block w-32 rounded-md bg-[var(--console-panel)] px-2 py-1 text-[12px] ring-1 ring-[var(--console-line)]"
            />
          </label>
          <label className="flex items-center gap-1 text-[12px] text-[var(--console-muted)]">
            <input type="checkbox" name="syncEnabled" value="1" defaultChecked={Boolean(health.scheduleCron)} />
            Scheduled
          </label>
          <button type="submit" className={button}>
            Save schedule
          </button>
        </form>
      ) : null}

      {connected && supportsWrite ? (
        <form action={setConnectorAccessModeAction} className="space-y-2 border-t border-[var(--console-line)] pt-3">
          <input type="hidden" name="connector" value={health.key} />
          {health.accessMode === "readwrite" ? (
            <>
              <input type="hidden" name="mode" value="read" />
              <button type="submit" className={button}>
                Switch back to read-only
              </button>
            </>
          ) : (
            <>
              <input type="hidden" name="mode" value="readwrite" />
              <p className="text-[12px] text-[var(--console-muted)]">
                This connector is read-only. Enabling write access lets Consol change data in
                the provider
                {writeScopes.length ? ` and requests: ${writeScopes.join(", ")}` : ""}.
              </p>
              <label className="flex items-center gap-1 text-[12px] text-[var(--console-ink)]">
                <input type="checkbox" name="confirmWrite" value="1" required />I understand and
                want to enable write access
              </label>
              <button type="submit" className={button}>
                Enable write access
              </button>
            </>
          )}
        </form>
      ) : null}

      {runs.length ? (
        <div className="border-t border-[var(--console-line)] pt-3">
          <h3 className="text-[12px] font-semibold text-[var(--console-ink)]">Recent syncs</h3>
          <ul className="mt-1 space-y-1">
            {runs.map((run) => (
              <li key={run.id} className="flex justify-between gap-3 text-[12px]">
                <span className={run.status === "failed" ? "text-red-700" : "text-[var(--console-ink)]"}>
                  {run.status === "failed"
                    ? run.error.split(" — ")[0]
                    : run.status === "running"
                      ? "Running…"
                      : `${run.factsWritten} facts${run.rangeStart ? ` · ${run.rangeStart} – ${run.rangeEnd}` : ""}`}
                </span>
                <span className="shrink-0 text-[var(--console-faint)]">
                  {run.trigger} · {time(run.startedAt)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
