import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Identity } from "../../cursor/identity";
import {
  DEMO_VIEWER,
  devAuthEnabled,
  gateDecision,
  isPublicPath,
  loginUrl,
  resolveViewer,
  type AuthEnv,
  type GateInput,
} from "@/lib/access";
import type { SessionUser } from "@/lib/google-auth/session";

function cursorIdentity(simulated: boolean): Identity {
  return {
    verified: true,
    simulated,
    token: simulated ? "" : "tok",
    sub: simulated ? "user:dev" : "user:7",
    email: "cursor@example.com",
    emailVerified: true,
    name: "Cursor Person",
    idp: { provider: "cursor", sub: "7" },
    stage: "production",
    expiresAt: new Date(Date.now() + 60_000),
    claims: {},
    kind: "person",
    userId: simulated ? 0 : 7,
    appVisibility: "private",
  };
}

const REAL_CURSOR = cursorIdentity(false);
const SIMULATED_CURSOR = cursorIdentity(true);
const NO_IDENTITY: Identity = { verified: false, reason: "missing_header" };
const SESSION: SessionUser = {
  sub: "google:1",
  email: "ada@example.com",
  name: "Ada",
  provider: "google",
};

const DEV_ON: AuthEnv = { NODE_ENV: "development", CONSOL_DEMO_AUTH: "1" };
const DEV_OFF: AuthEnv = { NODE_ENV: "development" };
const PROD_WITH_FLAG: AuthEnv = { NODE_ENV: "production", CONSOL_DEMO_AUTH: "1" };
const PROD: AuthEnv = { NODE_ENV: "production" };
const ALL_ENVS = { DEV_ON, DEV_OFF, PROD_WITH_FLAG, PROD };

describe("devAuthEnabled", () => {
  it("requires CONSOL_DEMO_AUTH=1 outside production", () => {
    assert.equal(devAuthEnabled(DEV_ON), true);
    assert.equal(devAuthEnabled({ CONSOL_DEMO_AUTH: "1" }), true); // node --test: NODE_ENV unset
    assert.equal(devAuthEnabled(DEV_OFF), false);
    assert.equal(devAuthEnabled(PROD_WITH_FLAG), false);
    assert.equal(devAuthEnabled({ NODE_ENV: "development", CONSOL_DEMO_AUTH: "true" }), false);
  });

  it("does not treat host markers as demo auth (VERCEL alone is not enough)", () => {
    // AuthEnv intentionally omits VERCEL / Railway; only CONSOL_DEMO_AUTH gates demo.
    assert.equal(devAuthEnabled(DEV_OFF), false);
    assert.equal(resolveViewer(NO_IDENTITY, null, DEV_OFF), null);
    assert.equal(resolveViewer(NO_IDENTITY, null, { NODE_ENV: "development" }), null);
  });
});

describe("resolveViewer", () => {
  it("accepts a gate-signed Cursor identity in every environment", () => {
    for (const [name, env] of Object.entries(ALL_ENVS)) {
      const viewer = resolveViewer(REAL_CURSOR, null, env);
      assert.equal(viewer?.via, "cursor", name);
      assert.equal(viewer?.sub, "user:7", name);
    }
  });

  it("prefers a real Cursor identity over a session", () => {
    assert.equal(resolveViewer(REAL_CURSOR, SESSION, PROD)?.via, "cursor");
  });

  it("accepts a login session in every environment", () => {
    for (const [name, env] of Object.entries(ALL_ENVS)) {
      for (const identity of [NO_IDENTITY, SIMULATED_CURSOR]) {
        const viewer = resolveViewer(identity, SESSION, env);
        assert.equal(viewer?.via, "google", name);
        assert.equal(viewer?.sub, "google:1", name);
      }
    }
  });

  it("only accepts the simulated Cursor viewer with dev auth enabled", () => {
    assert.equal(resolveViewer(SIMULATED_CURSOR, null, DEV_ON)?.sub, "user:dev");
    assert.equal(resolveViewer(SIMULATED_CURSOR, null, DEV_OFF), null);
    assert.equal(resolveViewer(SIMULATED_CURSOR, null, PROD_WITH_FLAG), null);
    assert.equal(resolveViewer(SIMULATED_CURSOR, null, PROD), null);
  });

  it("only serves the demo teammate with dev auth enabled", () => {
    assert.deepEqual(resolveViewer(NO_IDENTITY, null, DEV_ON), DEMO_VIEWER);
    assert.equal(resolveViewer(NO_IDENTITY, null, DEV_OFF), null);
    assert.equal(resolveViewer(NO_IDENTITY, null, PROD_WITH_FLAG), null);
    assert.equal(resolveViewer(NO_IDENTITY, null, PROD), null);
  });

  it("treats an unverified identity with no session as signed out", () => {
    const bad: Identity = { verified: false, reason: "bad_signature" };
    assert.equal(resolveViewer(bad, null, PROD), null);
  });
});

describe("isPublicPath", () => {
  it("allows the public pages and auth endpoints", () => {
    for (const path of [
      "/",
      "/login",
      "/api/health",
      "/opengraph-image",
      "/api/auth/google",
      "/api/auth/google/callback",
      "/api/auth/github",
      "/api/auth/github/callback",
      "/api/auth/logout",
      "/_next/static/chunk.js",
      "/api/triggers/ftr_1/run",
      "/api/discord/interactions",
    ]) {
      assert.equal(isPublicPath(path), true, path);
    }
  });

  it("only exempts the trigger endpoints, not look-alike paths", () => {
    for (const path of ["/api/triggers", "/api/triggersx/1/run", "/app/triggers/1"]) {
      assert.equal(isPublicPath(path), false, path);
    }
  });

  it("only exempts Discord under /api/discord/", () => {
    assert.equal(isPublicPath("/api/discordx/interactions"), false);
    assert.equal(isPublicPath("/app/discord"), false);
  });

  it("protects the app and every other API route", () => {
    for (const path of [
      "/app",
      "/app/work/abc",
      "/app/flows/edit/f1",
      "/api/chat",
      "/api/proposals/p1/confirm",
      "/api/work/activity",
      "/api/teammates/eng/chat",
      "/api/connectors/github/oauth/start",
      "/api/authx",
      "/api/healthz",
      "/login/extra",
    ]) {
      assert.equal(isPublicPath(path), false, path);
    }
  });
});

describe("gateDecision", () => {
  const base: GateInput = {
    pathname: "/app",
    search: "",
    method: "GET",
    isServerAction: false,
    authenticated: false,
  };
  const decide = (overrides: Partial<GateInput>) => gateDecision({ ...base, ...overrides });

  it("lets signed-in requests through", () => {
    for (const pathname of ["/app", "/api/chat", "/app/work/1"]) {
      for (const method of ["GET", "POST"]) {
        assert.deepEqual(decide({ pathname, method, authenticated: true }), { action: "allow" });
      }
    }
  });

  it("lets public paths through while signed out", () => {
    assert.deepEqual(decide({ pathname: "/login", search: "?signed_out=1" }), { action: "allow" });
    assert.deepEqual(decide({ pathname: "/api/auth/logout", method: "POST" }), { action: "allow" });
    assert.deepEqual(decide({ pathname: "/api/health" }), { action: "allow" });
  });

  it("redirects signed-out page navigations to login with returnTo", () => {
    assert.deepEqual(decide({ pathname: "/app" }), {
      action: "redirect",
      location: "/login?returnTo=%2Fapp",
    });
    assert.deepEqual(decide({ pathname: "/app/work/abc", search: "?tab=log&x=1" }), {
      action: "redirect",
      location: loginUrl("/app/work/abc?tab=log&x=1"),
    });
    assert.equal(decide({ pathname: "/app/flows/edit/f1", method: "HEAD" }).action, "redirect");
  });

  it("lets trigger calls reach their handler (which checks the token itself)", () => {
    assert.deepEqual(decide({ pathname: "/api/triggers/ftr_1/run", method: "POST" }), {
      action: "allow",
    });
  });

  it("returns 401 for signed-out API calls", () => {
    for (const pathname of [
      "/api/chat",
      "/api/proposals/p1",
      "/api/work/activity",
      "/api/teammates/eng/chat",
      "/api/knowledge-proposals/k1/confirm",
      "/api/triggers",
    ]) {
      for (const method of ["GET", "POST", "DELETE"]) {
        assert.deepEqual(decide({ pathname, method }), { action: "unauthorized" }, `${method} ${pathname}`);
      }
    }
  });

  it("returns 401 for signed-out server actions and non-GET page requests", () => {
    assert.deepEqual(decide({ method: "POST", isServerAction: true }), { action: "unauthorized" });
    assert.deepEqual(decide({ pathname: "/app/work", method: "POST" }), { action: "unauthorized" });
    assert.deepEqual(decide({ pathname: "/app/work", isServerAction: true }), { action: "unauthorized" });
  });

  it("redirects the GitHub connector OAuth hops to login", () => {
    for (const pathname of [
      "/api/connectors/github/oauth/start",
      "/api/connectors/github/oauth/callback",
    ]) {
      assert.deepEqual(decide({ pathname, search: "?code=x&state=y" }), {
        action: "redirect",
        location: loginUrl("/app/connectors/github"),
      });
      assert.deepEqual(decide({ pathname, method: "POST" }), { action: "unauthorized" });
    }
  });
});
