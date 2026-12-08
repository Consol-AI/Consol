/**
 * Standard connector framework. Start with docs/connectors.md and the
 * skeleton in ./_template.
 */
export type * from "@/lib/connectors/types";
export type { ConnectorConnection } from "@/lib/connectors/connections";
export {
  ConnectorError,
  connectorErrorFromResponse,
  isConnectorError,
  safeMessageFor,
  toConnectorError,
} from "@/lib/connectors/errors";
export {
  defineConnector,
  getConnector,
  listConnectors,
  registerConnector,
} from "@/lib/connectors/registry";
export { redact } from "@/lib/connectors/redact";
export {
  assertWriteAllowed,
  checkGrantedScopes,
  requestedScopes,
} from "@/lib/connectors/scopes";
export {
  connectApiKey,
  connectorSupportsWrite,
  disconnectConnector,
  getConnectorSettings,
  setConnectorAccessMode,
  syncConnectorNow,
  testConnector,
  updateConnectorConfig,
  updateConnectorSchedule,
} from "@/lib/connectors/lifecycle";
export {
  deriveHealth,
  formatAge,
  getConnectorHealth,
  getOneConnectorHealth,
} from "@/lib/connectors/health";
export {
  connectorStatusContextFor,
  formatConnectorStatusContext,
} from "@/lib/connectors/context";
export {
  listConnectorSyncRuns,
  runConnectorSync,
  syncRangeFor,
  syncWindowDaysFor,
} from "@/lib/connectors/sync";
