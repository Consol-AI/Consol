import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AccountStore, IdentityRecord } from "@/lib/google-auth/accounts";
import { loginErrorMessage } from "@/lib/google-auth/errors";
import { pkceChallenge, type FetchLike } from "@/lib/google-auth/oidc";
import { readSessionToken } from "@/lib/google-auth/session";
import { resolveGithubAccount } from "@/lib/github-auth/accounts";
import { completeGithubLogin } from "@/lib/github-auth/callback";
import {
  buildGithubLoginAuthorizeUrl,
  createGithubTxn,
  GITHUB_API_EMAILS_URL,
  GITHUB_API_USER_URL,
  GITHUB_TOKEN_URL,
  openGithubTxn,
  pickVerifiedEmail,
  sealGithubTxn,
  type GithubProfile,
} from "@/lib/github-auth/oauth";

const CLIENT_ID = "Iv1.github-client";
const CLIENT_SECRET = "gh-client-secret-shh";
const SECRET = new TextEncoder().encode("test-session-secret");
const ACCESS_TOKEN = "gho_supersecrettoken";

/* ------------------------------------------------------------------ */

describe("GitHub authorize URL + transaction", () => {
  it("uses identity scopes, state and PKCE S256", () => {
    const txn = createGithubTxn("/app/work");
    const url = new URL(
      buildGithubLoginAuthorizeUrl({ clientId: CLIENT_ID, redirectUri: "http://x/cb", txn }),
    );
    assert.equal(url.origin + url.pathname, "https://github.com/login/oauth/authorize");
    assert.equal(url.searchParams.get("client_id"), CLIENT_ID);
    assert.equal(url.searchParams.get("redirect_uri"), "http://x/cb");
    assert.equal(url.searchParams.get("scope"), "read:user user:email");
    assert.equal(url.searchParams.get("state"), txn.state);
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(url.searchParams.get("code_challenge"), pkceChallenge(txn.codeVerifier));
    assert.ok(txn.state.length >= 22, "state has >=128 bits of entropy");
  });

  it("sanitizes returnTo against open redirects", () => {
    for (const bad of ["https://evil.com", "//evil.com", "javascript:alert(1)", "/\\evil.com"]) {
      assert.equal(createGithubTxn(bad).returnTo, "/app", bad);
    }
    assert.equal(createGithubTxn("/app/flows?x=1").returnTo, "/app/flows?x=1");
  });

  it("seals and opens the transaction cookie; rejects other secrets", async () => {
    const txn = createGithubTxn("/app/work");
    const sealed = await sealGithubTxn(txn, SECRET);
    assert.deepEqual(await openGithubTxn(sealed, SECRET), txn);
    assert.equal(await openGithubTxn(sealed, new TextEncoder().encode("nope")), null);
    assert.equal(await openGithubTxn(`${sealed}x`, SECRET), null);
    assert.equal(await openGithubTxn(undefined, SECRET), null);
  });
});

describe("pickVerifiedEmail", () => {
  it("prefers the primary verified email", () => {
    assert.equal(
      pickVerifiedEmail([
        { email: "other@example.com", primary: false, verified: true },
        { email: "main@example.com", primary: true, verified: true },
      ]),
      "main@example.com",
    );
  });

  it("falls back to another verified email and ignores unverified ones", () => {
    assert.equal(
      pickVerifiedEmail([
        { email: "main@example.com", primary: true, verified: false },
        { email: "alt@example.com", primary: false, verified: true },
      ]),
      "alt@example.com",
    );
    assert.equal(
      pickVerifiedEmail([{ email: "main@example.com", primary: true, verified: false }]),
      "",
    );
    assert.equal(pickVerifiedEmail(null), "");
  });
});

/* ------------------------------------------------------------------ */

function memoryStore() {
  const identities = new Map<string, IdentityRecord & { login: string }>();
  const touches: Array<string | undefined> = [];
  const store: AccountStore = {
    async findIdentity(provider, subject) {
      return identities.get(`${provider}:${subject}`) ?? null;
    },
    async touchIdentity(provider, subject, login) {
      touches.push(login);
      const row = identities.get(`${provider}:${subject}`);
      if (row && login !== undefined) row.login = login;
    },
    async findUserByEmail() {
      throw new Error("GitHub sign-in must not look users up by email");
    },
    async insertIdentity(row) {
      const key = `${row.provider}:${row.subject}`;
      if (!identities.has(key)) {
        identities.set(key, {
          user_sub: row.userSub,
          email_at_link: row.email,
          display_name: row.name,
          login: row.login ?? "",
        });
      }
    },
  };
  return { store, identities, touches };
}

const PROFILE: GithubProfile = {
  id: "583231",
  login: "octocat",
  name: "The Octocat",
  email: "octocat@example.com",
  avatarUrl: "",
};

describe("resolveGithubAccount", () => {
  it("creates a new user on first login", async () => {
    const { store, identities } = memoryStore();
    const { user, outcome } = await resolveGithubAccount(PROFILE, store);
    assert.equal(outcome, "created");
    assert.deepEqual(user, {
      sub: "github:583231",
      email: "octocat@example.com",
      name: "The Octocat",
      provider: "github",
    });
    assert.equal(identities.get("github:583231")?.login, "octocat");
  });

  it("returns the same user after a username change and updates the login", async () => {
    const { store, identities, touches } = memoryStore();
    const first = await resolveGithubAccount(PROFILE, store);
    const again = await resolveGithubAccount({ ...PROFILE, login: "octo-renamed" }, store);
    assert.equal(again.outcome, "returning");
    assert.equal(again.user.sub, first.user.sub);
    assert.equal(identities.size, 1);
    assert.deepEqual(touches, ["octo-renamed"]);
    assert.equal(identities.get("github:583231")?.login, "octo-renamed");
  });

  it("does not match a different GitHub id that reuses the same login", async () => {
    const { store, identities } = memoryStore();
    await resolveGithubAccount(PROFILE, store);
    const other = await resolveGithubAccount({ ...PROFILE, id: "999" }, store);
    assert.equal(other.outcome, "created");
    assert.equal(other.user.sub, "github:999");
    assert.equal(identities.size, 2);
  });

  it("falls back to the login when the GitHub profile has no name", async () => {
    const { store } = memoryStore();
    const { user } = await resolveGithubAccount({ ...PROFILE, name: "" }, store);
    assert.equal(user.name, "octocat");
  });
});

/* ------------------------------------------------------------------ */

type MockGithub = {
  token?: () => Response;
  user?: () => Response;
  emails?: () => Response;
};

function mockGithub(mock: MockGithub = {}) {
  const tokenBodies: URLSearchParams[] = [];
  const authHeaders: string[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    if (url === GITHUB_TOKEN_URL) {
      tokenBodies.push(new URLSearchParams(String(init?.body)));
      return (mock.token ?? (() => Response.json({ access_token: ACCESS_TOKEN })))();
    }
    authHeaders.push(new Headers(init?.headers).get("authorization") ?? "");
    if (url === GITHUB_API_USER_URL) {
      return (
        mock.user ??
        (() => Response.json({ id: 583231, login: "octocat", name: "The Octocat" }))
      )();
    }
    if (url === GITHUB_API_EMAILS_URL) {
      return (
        mock.emails ??
        (() =>
          Response.json([{ email: "octocat@example.com", primary: true, verified: true }]))
      )();
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  return { fetchImpl, tokenBodies, authHeaders };
}

describe("completeGithubLogin (callback integration, GitHub mocked)", () => {
  const config = { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET };
  const redirectUri = "http://127.0.0.1:43123/api/auth/github/callback";

  async function setup(returnTo = "/app/work") {
    const txn = createGithubTxn(returnTo);
    return { txn, cookie: await sealGithubTxn(txn, SECRET) };
  }

  it("signs in a new user, returns to the original page and never logs secrets", async () => {
    const { txn, cookie } = await setup("/app/work");
    const gh = mockGithub();
    const { store, identities } = memoryStore();
    const events: string[] = [];
    const result = await completeGithubLogin({
      params: new URLSearchParams({ code: "auth-code-123", state: txn.state }),
      txnCookie: cookie,
      config,
      redirectUri,
      secret: SECRET,
      fetchImpl: gh.fetchImpl,
      store,
      log: (event, detail) => events.push(`${event} ${JSON.stringify(detail)}`),
    });
    assert.ok(result.ok);
    assert.equal(result.returnTo, "/app/work");
    assert.equal(result.user.sub, "github:583231");
    assert.equal(result.user.provider, "github");
    assert.deepEqual(await readSessionToken(result.sessionToken, SECRET), result.user);
    assert.equal(identities.size, 1);

    // PKCE verifier + redirect URI were sent; token used as bearer for the API.
    const body = gh.tokenBodies[0]!;
    assert.equal(body.get("code_verifier"), txn.codeVerifier);
    assert.equal(body.get("redirect_uri"), redirectUri);
    assert.equal(body.get("code"), "auth-code-123");
    assert.deepEqual(gh.authHeaders, [`Bearer ${ACCESS_TOKEN}`, `Bearer ${ACCESS_TOKEN}`]);

    const logged = events.join("\n");
    assert.ok(logged.includes("auth.github.success"));
    for (const secret of ["auth-code-123", ACCESS_TOKEN, CLIENT_SECRET, txn.codeVerifier]) {
      assert.ok(!logged.includes(secret), `log leaked ${secret}`);
    }
  });

  it("signs a returning user into the same account (fresh session token)", async () => {
    const { store, identities } = memoryStore();
    const tokens: string[] = [];
    for (const login of ["octocat", "octo-renamed"]) {
      const { txn, cookie } = await setup();
      const gh = mockGithub({
        user: () => Response.json({ id: 583231, login, name: "The Octocat" }),
      });
      const result = await completeGithubLogin({
        params: new URLSearchParams({ code: "c", state: txn.state }),
        txnCookie: cookie,
        config,
        redirectUri,
        secret: SECRET,
        fetchImpl: gh.fetchImpl,
        store,
      });
      assert.ok(result.ok);
      assert.equal(result.user.sub, "github:583231");
      tokens.push(result.sessionToken);
    }
    assert.equal(identities.size, 1);
    assert.notEqual(tokens[0], tokens[1], "session id rotates on each login");
  });

  it("maps a cancelled consent screen to github_denied without calling GitHub", async () => {
    const { cookie } = await setup("/app/flows");
    const gh = mockGithub();
    const events: string[] = [];
    const result = await completeGithubLogin({
      params: new URLSearchParams({ error: "access_denied", state: "whatever" }),
      txnCookie: cookie,
      config,
      redirectUri,
      secret: SECRET,
      fetchImpl: gh.fetchImpl,
      store: memoryStore().store,
      log: (event) => events.push(event),
    });
    assert.deepEqual(result, { ok: false, error: "github_denied", returnTo: "/app/flows" });
    assert.equal(gh.tokenBodies.length, 0);
    assert.ok(events.includes("auth.github.failure"));
    assert.ok(loginErrorMessage("github_denied")?.includes("cancelled"));
  });

  it("rejects missing, mismatched, forged or expired state and logs it", async () => {
    const { txn, cookie } = await setup();
    const otherCookie = await sealGithubTxn(createGithubTxn("/app"), SECRET);
    const forgedCookie = await sealGithubTxn(txn, new TextEncoder().encode("attacker"));
    const cases: Array<{ params: Record<string, string>; cookie: string | undefined }> = [
      { params: { code: "c" }, cookie },
      { params: { code: "c", state: "forged" }, cookie },
      { params: { code: "c", state: txn.state }, cookie: undefined },
      { params: { code: "c", state: txn.state }, cookie: otherCookie },
      { params: { code: "c", state: txn.state }, cookie: forgedCookie },
    ];
    for (const c of cases) {
      const gh = mockGithub();
      const events: string[] = [];
      const result = await completeGithubLogin({
        params: new URLSearchParams(c.params),
        txnCookie: c.cookie,
        config,
        redirectUri,
        secret: SECRET,
        fetchImpl: gh.fetchImpl,
        store: memoryStore().store,
        log: (event) => events.push(event),
      });
      assert.deepEqual(result, { ok: false, error: "github_state" }, JSON.stringify(c));
      assert.equal(gh.tokenBodies.length, 0);
      assert.ok(events.includes("security.github_oauth_state_mismatch"));
      assert.ok(events.includes("auth.github.failure"));
    }
  });

  it("treats a stale or replayed code (bad_verification_code) as an expired attempt", async () => {
    const { txn, cookie } = await setup();
    const gh = mockGithub({
      token: () =>
        Response.json({ error: "bad_verification_code", error_description: "expired" }),
    });
    const result = await completeGithubLogin({
      params: new URLSearchParams({ code: "used-code", state: txn.state }),
      txnCookie: cookie,
      config,
      redirectUri,
      secret: SECRET,
      fetchImpl: gh.fetchImpl,
      store: memoryStore().store,
    });
    assert.equal(!result.ok && result.error, "github_state");
  });

  it("blocks sign-in when the GitHub account has no verified email", async () => {
    const { txn, cookie } = await setup();
    const gh = mockGithub({
      emails: () =>
        Response.json([{ email: "octocat@example.com", primary: true, verified: false }]),
    });
    const { store, identities } = memoryStore();
    const result = await completeGithubLogin({
      params: new URLSearchParams({ code: "c", state: txn.state }),
      txnCookie: cookie,
      config,
      redirectUri,
      secret: SECRET,
      fetchImpl: gh.fetchImpl,
      store,
    });
    assert.equal(!result.ok && result.error, "github_no_email");
    assert.equal(identities.size, 0);
    assert.ok(loginErrorMessage("github_no_email")?.includes("verified email"));
  });

  it("maps GitHub 5xx / timeouts to github_unavailable", async () => {
    const failures: MockGithub[] = [
      { token: () => new Response("boom", { status: 502 }) },
      {
        token: () => {
          throw Object.assign(new Error("timed out"), { name: "TimeoutError" });
        },
      },
      { user: () => new Response("boom", { status: 503 }) },
      { emails: () => new Response("boom", { status: 500 }) },
      { token: () => Response.json({ error: "incorrect_client_credentials" }) },
    ];
    for (const failure of failures) {
      const { txn, cookie } = await setup();
      const gh = mockGithub(failure);
      const events: string[] = [];
      const result = await completeGithubLogin({
        params: new URLSearchParams({ code: "c", state: txn.state }),
        txnCookie: cookie,
        config,
        redirectUri,
        secret: SECRET,
        fetchImpl: gh.fetchImpl,
        store: memoryStore().store,
        log: (event, detail) => events.push(`${event} ${JSON.stringify(detail)}`),
      });
      assert.equal(!result.ok && result.error, "github_unavailable");
      assert.ok(!events.join("\n").includes(ACCESS_TOKEN));
    }
    assert.ok(loginErrorMessage("github_unavailable"));
  });
});
