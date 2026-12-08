/**
 * Connector registry. Built-in adapters are listed in `./adapters`; tests can
 * register throwaway adapters with `registerConnector`.
 */
import { BUILT_IN_CONNECTORS } from "@/lib/connectors/adapters";
import { normalizeFactSchedule } from "@/lib/facts/schedule";
import type { ConnectorAdapter } from "@/lib/connectors/types";

const KEY_RE = /^[a-z][a-z0-9-]{1,39}$/;
const PREFIX_RE = /^[a-z][a-z0-9]{1,15}_$/;

const registry = new Map<string, ConnectorAdapter>();
let builtInsLoaded = false;

function ensureBuiltIns() {
  if (builtInsLoaded) return;
  builtInsLoaded = true;
  // Adapters don't import this module (no import cycle), so validate here.
  for (const adapter of BUILT_IN_CONNECTORS) registry.set(adapter.key, defineConnector(adapter));
}

/**
 * Validate an adapter definition at module load so mistakes fail fast in
 * dev and CI. Returns the adapter unchanged (for `export default`).
 */
export function defineConnector<A extends ConnectorAdapter>(adapter: A): A {
  if (!KEY_RE.test(adapter.key)) {
    throw new Error(
      `Connector key "${adapter.key}" must be lowercase letters, digits and dashes.`,
    );
  }
  if (!adapter.name.trim()) {
    throw new Error(`Connector "${adapter.key}" needs a name.`);
  }
  if (!PREFIX_RE.test(adapter.factKeyPrefix)) {
    throw new Error(
      `Connector "${adapter.key}" factKeyPrefix must look like "abc_" (lowercase, ends with _).`,
    );
  }
  const schedule = normalizeFactSchedule(
    adapter.defaults.scheduleCron,
    adapter.defaults.scheduleTimezone ?? "UTC",
  );
  if (!schedule.ok) {
    throw new Error(`Connector "${adapter.key}" default schedule: ${schedule.error}`);
  }
  if (adapter.defaults.syncWindowDays < 1 || adapter.defaults.staleAfterMs <= 0) {
    throw new Error(`Connector "${adapter.key}" has invalid defaults.`);
  }
  const windows = adapter.defaults.windowOptions;
  if (
    windows &&
    (!windows.includes(adapter.defaults.syncWindowDays) ||
      windows.some((d) => !Number.isInteger(d) || d < 1))
  ) {
    throw new Error(
      `Connector "${adapter.key}" windowOptions must be whole days and include syncWindowDays.`,
    );
  }
  if (adapter.auth.kind === "oauth2" && adapter.auth.scopes.read.length === 0) {
    throw new Error(`Connector "${adapter.key}" must declare read scopes.`);
  }
  return adapter;
}

export function registerConnector(adapter: ConnectorAdapter): void {
  ensureBuiltIns();
  registry.set(adapter.key, defineConnector(adapter));
}

/** Test helper. */
export function unregisterConnector(key: string): void {
  registry.delete(key);
}

export function getConnector(key: string): ConnectorAdapter | null {
  ensureBuiltIns();
  return registry.get(key) ?? null;
}

export function listConnectors(): ConnectorAdapter[] {
  ensureBuiltIns();
  return [...registry.values()].sort((a, b) => a.name.localeCompare(b.name));
}
