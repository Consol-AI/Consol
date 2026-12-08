/**
 * Connector template — copy this folder to `src/lib/connectors/adapters/<key>/`,
 * fill in the TODOs, then add the adapter to BUILT_IN_CONNECTORS in
 * `src/lib/connectors/adapters/index.ts`. See docs/connectors.md.
 *
 * This file is type-checked and tested in CI but NOT registered.
 */
import {
  ConnectorError,
  connectorErrorFromResponse,
} from "@/lib/connectors/errors";
import { defineConnector } from "@/lib/connectors/registry";
import type {
  ConnectorContext,
  ConnectorFactWrite,
} from "@/lib/connectors/types";

// TODO: the provider's API base URL.
const API = "https://api.example.com/v1";

type SummaryResponse = {
  // TODO: shape of the provider's aggregate endpoint.
  visits: number;
  conversions: number;
  data_through?: string;
};

async function getJson<T>(ctx: ConnectorContext, path: string): Promise<T> {
  const token = await ctx.getAccessToken();
  const response = await ctx.fetch(`${API}${path}`, {
    headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
  });
  // Standard classification: 401/403 → auth, 429 → rate_limited, 5xx → transient.
  if (!response.ok) throw connectorErrorFromResponse(response, `GET ${path.split("?")[0]}`);
  return (await response.json()) as T;
}

export const templateConnector = defineConnector({
  key: "template", // TODO: stable key, also the URL segment (/app/connectors/<key>)
  name: "Template connector", // TODO: shown to people and in Forge's citations
  description: "TODO: one line on what this connector reads.",
  factKeyPrefix: "tpl_", // TODO: short prefix every fact key must start with

  // TODO: pick one auth kind.
  // OAuth 2.0 — read scopes only by default; write scopes need explicit opt-in:
  //   auth: {
  //     kind: "oauth2",
  //     authorizeUrl: "https://provider.example/oauth/authorize",
  //     tokenUrl: "https://provider.example/oauth/token",
  //     revokeUrl: "https://provider.example/oauth/revoke",
  //     clientEnv: { id: "PROVIDER_CLIENT_ID", secret: "PROVIDER_CLIENT_SECRET" },
  //     scopes: { read: ["read:stats"] },
  //     authorizeParams: { access_type: "offline", prompt: "consent" },
  //     describeAccount: async ({ accessToken, fetch }) => ({ id: "…", label: "…" }),
  //   },
  auth: {
    kind: "api_key",
    label: "API key",
    help: "TODO: where to create a read-only key.",
  },

  defaults: {
    scheduleCron: "0 6 * * *", // daily 06:00
    scheduleTimezone: "UTC",
    staleAfterMs: 36 * 60 * 60 * 1000, // 36h for a daily sync
    syncWindowDays: 28,
    expectedDataLagDays: 1, // TODO: provider reporting lag
  },

  async test(ctx) {
    try {
      await getJson<unknown>(ctx, "/me");
      return { ok: true };
    } catch (error) {
      const e = error instanceof ConnectorError ? error : new ConnectorError("permanent");
      return { ok: false, error: { code: e.code, message: e.safeMessage } };
    }
  },

  async sync(ctx, { range }) {
    // Read-only: never call ctx.assertWrite() from sync.
    const summary = await getJson<SummaryResponse>(
      ctx,
      `/summary?start=${range.start}&end=${range.end}`,
    );
    // Aggregates only (≤ 25 facts). Row-level data does not belong in Facts;
    // a top-N breakdown is ONE fact with `valueType: "table"`.
    const facts: ConnectorFactWrite[] = [
      {
        key: "tpl_visits_window",
        name: `Visits (last ${28} days)`,
        description: "TODO: precise definition Forge can rely on.",
        unit: "visits",
        // TODO: the kind of data (count, ratio, rank, duration, table, …);
        // see src/lib/facts/value-types.ts. The sync fails on a mismatch.
        valueType: "count",
        value: summary.visits,
        periodStart: range.start,
        periodEnd: range.end,
      },
      {
        key: "tpl_conversions_window",
        name: `Conversions (last ${28} days)`,
        unit: "conversions",
        valueType: "count",
        value: summary.conversions,
        periodStart: range.start,
        periodEnd: range.end,
      },
    ];
    return { facts, dataThrough: summary.data_through ?? range.end };
  },
});
