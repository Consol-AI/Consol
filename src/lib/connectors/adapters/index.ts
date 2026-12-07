import type { ConnectorAdapter } from "@/lib/connectors/types";

/**
 * Connectors built on the framework. Add new adapters here (see
 * docs/connectors.md). Google Search Console moves here in its own work item;
 * until then it keeps its dedicated routes under /api/connectors/search-console.
 */
export const BUILT_IN_CONNECTORS: ConnectorAdapter[] = [];
