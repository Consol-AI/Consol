import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertHttpUrl,
  executeHttpRequest,
  normalizeHttpMethod,
  parseHttpHeaders,
  renderHttpTemplate,
} from "@/lib/flows/http";

describe("http helpers", () => {
  it("fills {{placeholders}} from work-item vars", () => {
    assert.equal(
      renderHttpTemplate("https://hooks.test/{{slug}}?q={{q}}", {
        slug: "alpha",
        q: "hi world",
      }),
      "https://hooks.test/alpha?q=hi world",
    );
    assert.equal(renderHttpTemplate("plain", {}), "plain");
    assert.equal(renderHttpTemplate("{{missing}}", {}), "");
  });

  it("normalizes HTTP methods", () => {
    assert.equal(normalizeHttpMethod("post"), "POST");
    assert.equal(normalizeHttpMethod("GET"), "GET");
    assert.equal(normalizeHttpMethod(""), "GET");
    assert.equal(normalizeHttpMethod("TRACE"), "GET");
  });

  it("parses headers from lines or JSON", () => {
    assert.deepEqual(
      parseHttpHeaders("Authorization: Bearer x\n# skip\nContent-Type: application/json"),
      {
        Authorization: "Bearer x",
        "Content-Type": "application/json",
      },
    );
    assert.deepEqual(parseHttpHeaders('{"X-Test":"1"}'), { "X-Test": "1" });
    assert.throws(() => parseHttpHeaders("bad-line"), /Invalid header line/);
    assert.throws(() => parseHttpHeaders('{"X":1}'), /must be a string/);
  });

  it("requires absolute http(s) URLs", () => {
    assert.equal(assertHttpUrl("https://example.com/a").hostname, "example.com");
    assert.throws(() => assertHttpUrl("/relative"), /absolute/);
    assert.throws(() => assertHttpUrl("ftp://x"), /http or https/);
  });
});

describe("executeHttpRequest", () => {
  it("treats 2xx as success and records the body", async () => {
    const result = await executeHttpRequest({
      config: {
        method: "POST",
        url: "https://api.example.com/{{path}}",
        headersText: "Content-Type: application/json",
        body: '{"title":"{{title}}"}',
      },
      vars: { path: "hooks", title: "Hello" },
      fetchImpl: async (input, init) => {
        assert.equal(String(input), "https://api.example.com/hooks");
        assert.equal(init?.method, "POST");
        assert.equal(
          (init?.headers as Record<string, string>)["Content-Type"],
          "application/json",
        );
        assert.equal(init?.body, '{"title":"Hello"}');
        return new Response('{"ok":true}', {
          status: 201,
          statusText: "Created",
          headers: { "content-type": "application/json" },
        });
      },
    });
    assert.equal(result.outcome, "success");
    assert.equal(result.status, 201);
    assert.equal(result.responseBody, '{"ok":true}');
    assert.match(result.summary, /201 Created/);
  });

  it("routes non-2xx and network errors to failure", async () => {
    const badStatus = await executeHttpRequest({
      config: { method: "GET", url: "https://api.example.com/x", headersText: "", body: "" },
      vars: {},
      fetchImpl: async () => new Response("nope", { status: 503, statusText: "Unavailable" }),
    });
    assert.equal(badStatus.outcome, "failure");
    assert.equal(badStatus.status, 503);

    const network = await executeHttpRequest({
      config: { method: "GET", url: "https://api.example.com/x", headersText: "", body: "" },
      vars: {},
      fetchImpl: async () => {
        throw new Error("ECONNREFUSED");
      },
    });
    assert.equal(network.outcome, "failure");
    assert.match(network.summary, /ECONNREFUSED/);
  });

  it("does not send a body on GET", async () => {
    await executeHttpRequest({
      config: {
        method: "GET",
        url: "https://api.example.com",
        headersText: "",
        body: "should-not-send",
      },
      vars: {},
      fetchImpl: async (_input, init) => {
        assert.equal(init?.body, undefined);
        return new Response("", { status: 204 });
      },
    });
  });
});
