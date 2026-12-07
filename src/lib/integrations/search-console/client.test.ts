import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  listSearchConsoleSites,
  querySearchAnalytics,
} from "@/lib/integrations/search-console/client";
import type { FetchLike } from "@/lib/google-auth/oidc";

describe("search console client", () => {
  it("lists sites from the webmasters API", async () => {
    const fetchImpl: FetchLike = async (url, init) => {
      assert.equal(url, "https://www.googleapis.com/webmasters/v3/sites");
      assert.equal(
        (init?.headers as Record<string, string>).Authorization,
        "Bearer tok",
      );
      return new Response(
        JSON.stringify({
          siteEntry: [
            {
              siteUrl: "sc-domain:example.com",
              permissionLevel: "siteOwner",
            },
            { siteUrl: "https://www.example.com/", permissionLevel: "siteFullUser" },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };
    const sites = await listSearchConsoleSites("tok", fetchImpl);
    assert.equal(sites.length, 2);
    assert.equal(sites[0]?.siteUrl, "sc-domain:example.com");
  });

  it("queries search analytics for a property", async () => {
    const fetchImpl: FetchLike = async (url, init) => {
      assert.ok(
        String(url).includes(
          encodeURIComponent("sc-domain:example.com"),
        ),
      );
      assert.equal(init?.method, "POST");
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        startDate: string;
        endDate: string;
        dimensions?: string[];
      };
      assert.equal(body.startDate, "2026-03-01");
      assert.equal(body.endDate, "2026-03-07");
      assert.deepEqual(body.dimensions, ["query"]);
      return new Response(
        JSON.stringify({
          rows: [
            {
              keys: ["padel courts"],
              clicks: 12,
              impressions: 400,
              ctr: 0.03,
              position: 8.2,
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };
    const rows = await querySearchAnalytics(
      "tok",
      {
        siteUrl: "sc-domain:example.com",
        startDate: "2026-03-01",
        endDate: "2026-03-07",
        dimensions: ["query"],
      },
      fetchImpl,
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.clicks, 12);
  });
});
