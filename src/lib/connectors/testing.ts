/**
 * Test helpers for connector adapters: a scripted fake `fetch` and a
 * ready-made ConnectorContext. Import only from tests.
 */
import { assertWriteAllowed } from "@/lib/connectors/scopes";
import type {
  ConnectorAccessMode,
  ConnectorContext,
  FetchLike,
} from "@/lib/connectors/types";

export type FakeRoute = {
  /** Matches when the request URL contains this string (or regex matches). */
  match: string | RegExp;
  method?: string;
  status?: number;
  /**
   * Response body. A function is called per request, so one route can script
   * page-by-page responses (it can read `init.body`).
   */
  json?: unknown | ((url: string, init?: RequestInit) => unknown);
  headers?: Record<string, string>;
  /** Throw instead of responding (e.g. a network failure). */
  throws?: Error;
};

export type FakeFetch = FetchLike & {
  calls: { url: string; init?: RequestInit }[];
};

/** Returns the first matching route's response; 404 when nothing matches. */
export function fakeFetch(routes: FakeRoute[]): FakeFetch {
  const calls: FakeFetch["calls"] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const method = (init?.method ?? "GET").toUpperCase();
    const route = routes.find(
      (r) =>
        (typeof r.match === "string" ? url.includes(r.match) : r.match.test(url)) &&
        (!r.method || r.method.toUpperCase() === method),
    );
    if (!route) return new Response("not found", { status: 404 });
    if (route.throws) throw route.throws;
    const body = typeof route.json === "function" ? route.json(url, init) : route.json;
    return new Response(body === undefined ? "" : JSON.stringify(body), {
      status: route.status ?? 200,
      headers: { "Content-Type": "application/json", ...route.headers },
    });
  }) as FakeFetch;
  impl.calls = calls;
  return impl;
}

export function fakeContext(input: {
  fetch: FetchLike;
  accessToken?: string;
  config?: Record<string, unknown>;
  accessMode?: ConnectorAccessMode;
  connectorKey?: string;
}): ConnectorContext {
  const accessMode = input.accessMode ?? "read";
  return {
    organizationId: "org_test",
    connectionId: "con_test",
    connectorKey: input.connectorKey ?? "test",
    config: input.config ?? {},
    accessMode,
    getAccessToken: async () => input.accessToken ?? "test-token",
    fetch: input.fetch,
    signal: new AbortController().signal,
    assertWrite: () => assertWriteAllowed(accessMode),
  };
}
