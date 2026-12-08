import { googleAnalyticsConnector } from "@/lib/connectors/adapters/google-analytics/adapter";
import { googleCalendarConnector } from "@/lib/connectors/adapters/google-calendar/adapter";
import { searchConsoleConnector } from "@/lib/connectors/adapters/search-console/adapter";
import type { ConnectorAdapter } from "@/lib/connectors/types";

/**
 * Connectors built on the framework. Add new adapters here (see
 * docs/connectors.md). Adapters must not import `@/lib/connectors/registry`
 * (the registry validates them with `defineConnector` when it loads them).
 */
export const BUILT_IN_CONNECTORS: ConnectorAdapter[] = [
  searchConsoleConnector,
  googleAnalyticsConnector,
  googleCalendarConnector,
];
