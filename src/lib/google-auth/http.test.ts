import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { publicRequestOrigin } from "@/lib/google-auth/http";

describe("publicRequestOrigin", () => {
  it("uses x-forwarded host and proto when present", () => {
    const request = new Request("http://127.0.0.1:43123/api/x", {
      headers: {
        host: "127.0.0.1:43123",
        "x-forwarded-host": "app.example.com",
        "x-forwarded-proto": "https",
      },
    });
    assert.equal(publicRequestOrigin(request), "https://app.example.com");
  });

  it("falls back to the Host header", () => {
    const request = new Request("http://127.0.0.1:43123/api/x", {
      headers: { host: "127.0.0.1:43123" },
    });
    assert.equal(publicRequestOrigin(request), "http://127.0.0.1:43123");
  });
});
