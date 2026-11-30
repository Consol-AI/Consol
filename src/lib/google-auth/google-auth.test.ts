import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type JWTVerifyGetKey,
} from "jose";
import {
  resolveGoogleAccount,
  type AccountStore,
  type ExistingUser,
  type IdentityRecord,
} from "@/lib/google-auth/accounts";
import { completeGoogleLogin } from "@/lib/google-auth/callback";
import { loginErrorMessage } from "@/lib/google-auth/errors";
import {
  buildGoogleAuthorizeUrl,
  createGoogleTxn,
  GoogleAuthError,
  GOOGLE_TOKEN_URL,
  openGoogleTxn,
  pkceChallenge,
  safeReturnTo,
  sealGoogleTxn,
  verifyGoogleIdToken,
  type FetchLike,
  type GoogleProfile,
} from "@/lib/google-auth/oidc";
import {
  cookieFromHeader,
  createSessionToken,
  readSessionToken,
} from "@/lib/google-auth/session";

const CLIENT_ID = "client-123.apps.googleusercontent.com";
const SECRET = new TextEncoder().encode("test-session-secret");

let privateKey: CryptoKey;
let otherPrivateKey: CryptoKey;
let jwks: JWTVerifyGetKey;

before(async () => {
  const pair = await generateKeyPair("RS256", { extractable: true });
  const other = await generateKeyPair("RS256", { extractable: true });
  privateKey = pair.privateKey;
  otherPrivateKey = other.privateKey;
  const jwk = await exportJWK(pair.publicKey);
  jwks = createLocalJWKSet({ keys: [{ ...jwk, kid: "k1", alg: "RS256", use: "sig" }] });
});

async function idToken(
  overrides: Record<string, unknown> = {},
  opts: { key?: CryptoKey; exp?: number | string } = {},
): Promise<string> {
  const claims = {
    email: "ada@example.com",
    email_verified: true,
    name: "Ada Lovelace",
    nonce: "nonce-1",
    ...overrides,
  };
  const jwt = new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer((overrides.iss as string) ?? "https://accounts.google.com")
    .setAudience((overrides.aud as string) ?? CLIENT_ID)
    .setSubject((overrides.sub as string) ?? "g-111")
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? "5m");
  return jwt.sign(opts.key ?? privateKey);
}

async function rejectCode(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof GoogleAuthError);
    assert.equal(error.code, code);
    return true;
  });
}

/* ------------------------------------------------------------------ */

describe("safeReturnTo", () => {
  it("keeps same-origin paths", () => {
    assert.equal(safeReturnTo("/app/work?x=1#y"), "/app/work?x=1#y");
  });

  it("rejects external and protocol-relative targets", () => {
    for (const bad of [
      "https://evil.example/app",
      "//evil.example",
      "/\\evil.example",
      "\\\\evil.example",
      "javascript:alert(1)",
      "/\t/evil.example",
      "",
      null,
      undefined,
    ]) {
      assert.equal(safeReturnTo(bad), "/app", String(bad));
    }
  });
});

describe("session tokens", () => {
  it("round-trips and rejects tampering or a different secret", async () => {
    const user = { sub: "google:1", email: "a@b.c", name: "A", provider: "google" as const };
    const token = await createSessionToken(user, SECRET);
    assert.deepEqual(await readSessionToken(token, SECRET), user);
    assert.equal(await readSessionToken(`${token}x`, SECRET), null);
    assert.equal(
      await readSessionToken(token, new TextEncoder().encode("other-secret")),
      null,
    );
    assert.equal(await readSessionToken(undefined, SECRET), null);
  });

  it("mints a distinct token per login", async () => {
    const user = { sub: "google:1", email: "a@b.c", name: "A", provider: "google" as const };
    assert.notEqual(
      await createSessionToken(user, SECRET),
      await createSessionToken(user, SECRET),
    );
  });

  it("parses cookies from a raw header", () => {
    assert.equal(cookieFromHeader("a=1; consol_session=abc.def; b=2", "consol_session"), "abc.def");
    assert.equal(cookieFromHeader("a=1", "consol_session"), undefined);
  });
});

describe("authorize URL + transaction", () => {
  it("uses PKCE S256, state, nonce and openid scopes", async () => {
    const txn = createGoogleTxn("https://evil.example");
    assert.equal(txn.returnTo, "/app");
    const url = new URL(
      buildGoogleAuthorizeUrl({ clientId: CLIENT_ID, redirectUri: "http://x/cb", txn }),
    );
    assert.equal(url.searchParams.get("response_type"), "code");
    assert.equal(url.searchParams.get("scope"), "openid email profile");
    assert.equal(url.searchParams.get("state"), txn.state);
    assert.equal(url.searchParams.get("nonce"), txn.nonce);
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(url.searchParams.get("code_challenge"), pkceChallenge(txn.codeVerifier));
    assert.notEqual(txn.codeVerifier, pkceChallenge(txn.codeVerifier));
  });

  it("seals and opens the transaction cookie", async () => {
    const txn = createGoogleTxn("/app/work");
    const sealed = await sealGoogleTxn(txn, SECRET);
    assert.deepEqual(await openGoogleTxn(sealed, SECRET), txn);
    assert.equal(await openGoogleTxn(sealed, new TextEncoder().encode("nope")), null);
  });
});

describe("verifyGoogleIdToken", () => {
  const verify = (token: string, extra: { allowedHostedDomain?: string } = {}) =>
    verifyGoogleIdToken({ idToken: token, clientId: CLIENT_ID, nonce: "nonce-1", jwks, ...extra });

  it("accepts a valid token", async () => {
    const profile = await verify(await idToken());
    assert.equal(profile.sub, "g-111");
    assert.equal(profile.email, "ada@example.com");
  });

  it("accepts the bare accounts.google.com issuer", async () => {
    await verify(await idToken({ iss: "accounts.google.com" }));
  });

  it("rejects wrong audience", async () => {
    await rejectCode(verify(await idToken({ aud: "someone-else" })), "invalid_id_token");
  });

  it("rejects wrong issuer", async () => {
    await rejectCode(verify(await idToken({ iss: "https://evil.example" })), "invalid_id_token");
  });

  it("rejects expired tokens", async () => {
    const past = Math.floor(Date.now() / 1000) - 3600;
    await rejectCode(verify(await idToken({}, { exp: past })), "invalid_id_token");
  });

  it("rejects a bad signature", async () => {
    await rejectCode(verify(await idToken({}, { key: otherPrivateKey })), "invalid_id_token");
  });

  it("rejects a mismatched nonce", async () => {
    await rejectCode(verify(await idToken({ nonce: "other" })), "invalid_id_token");
  });

  it("rejects unverified email", async () => {
    await rejectCode(verify(await idToken({ email_verified: false })), "email_unverified");
  });

  it("enforces the hosted domain when configured", async () => {
    await rejectCode(
      verify(await idToken({ hd: "other.com" }), { allowedHostedDomain: "acme.com" }),
      "domain_not_allowed",
    );
    await verify(await idToken({ hd: "acme.com" }), { allowedHostedDomain: "acme.com" });
  });
});

/* ------------------------------------------------------------------ */

function memoryStore(seed: {
  identities?: Array<IdentityRecord & { subject: string }>;
  members?: ExistingUser[];
} = {}) {
  const identities = new Map<string, IdentityRecord>();
  for (const row of seed.identities ?? []) identities.set(`google:${row.subject}`, row);
  const members = seed.members ?? [];
  let touches = 0;
  const store: AccountStore = {
    async findIdentity(provider, subject) {
      return identities.get(`${provider}:${subject}`) ?? null;
    },
    async touchIdentity() {
      touches += 1;
    },
    async findUserByEmail(email) {
      return members.find((m) => m.email.toLowerCase() === email.toLowerCase()) ?? null;
    },
    async insertIdentity(row) {
      const key = `${row.provider}:${row.subject}`;
      if (!identities.has(key)) {
        identities.set(key, {
          user_sub: row.userSub,
          email_at_link: row.email,
          display_name: row.name,
        });
      }
    },
  };
  return { store, identities, touches: () => touches };
}

const PROFILE: GoogleProfile = {
  sub: "g-111",
  email: "ada@example.com",
  name: "Ada Lovelace",
  picture: "",
  hostedDomain: "",
};

describe("resolveGoogleAccount", () => {
  it("creates a new user on first login", async () => {
    const { store, identities } = memoryStore();
    const { user, outcome } = await resolveGoogleAccount(PROFILE, store);
    assert.equal(outcome, "created");
    assert.equal(user.sub, "google:g-111");
    assert.equal(user.name, "Ada Lovelace");
    assert.equal(identities.size, 1);
  });

  it("returns the same user on a later login (matched by sub, not email)", async () => {
    const { store, identities, touches } = memoryStore();
    const first = await resolveGoogleAccount(PROFILE, store);
    const again = await resolveGoogleAccount(
      { ...PROFILE, email: "ada@new-domain.example" },
      store,
    );
    assert.equal(again.outcome, "returning");
    assert.equal(again.user.sub, first.user.sub);
    assert.equal(identities.size, 1);
    assert.equal(touches(), 1);
  });

  it("links to an existing member with the same verified email", async () => {
    const { store } = memoryStore({
      members: [{ user_sub: "user:42", display_name: "Ada L.", email: "ADA@example.com" }],
    });
    const { user, outcome } = await resolveGoogleAccount(PROFILE, store);
    assert.equal(outcome, "linked");
    assert.equal(user.sub, "user:42");
    assert.equal(user.name, "Ada L.");
    const again = await resolveGoogleAccount(PROFILE, store);
    assert.equal(again.user.sub, "user:42");
  });
});

/* ------------------------------------------------------------------ */

describe("completeGoogleLogin (callback integration)", () => {
  const config = { clientId: CLIENT_ID, clientSecret: "shh" };
  const redirectUri = "http://127.0.0.1:43123/api/auth/google/callback";

  async function setup(returnTo = "/app/work") {
    const txn = { ...createGoogleTxn(returnTo), nonce: "nonce-1" };
    return { txn, cookie: await sealGoogleTxn(txn, SECRET) };
  }

  function tokenEndpoint(
    respond: (body: URLSearchParams) => Promise<Response> | Response,
  ): { fetchImpl: FetchLike; calls: URLSearchParams[] } {
    const calls: URLSearchParams[] = [];
    const fetchImpl: FetchLike = async (url, init) => {
      assert.equal(url, GOOGLE_TOKEN_URL);
      const body = new URLSearchParams(String(init?.body));
      calls.push(body);
      return respond(body);
    };
    return { fetchImpl, calls };
  }

  it("signs in a new user and returns to the original page", async () => {
    const { txn, cookie } = await setup("/app/work");
    const token = await idToken();
    const { fetchImpl, calls } = tokenEndpoint(() =>
      Response.json({ id_token: token, access_token: "ya29.secret" }),
    );
    const { store } = memoryStore();
    const events: string[] = [];
    const result = await completeGoogleLogin({
      params: new URLSearchParams({ code: "auth-code", state: txn.state }),
      txnCookie: cookie,
      config,
      redirectUri,
      secret: SECRET,
      fetchImpl,
      jwks,
      store,
      log: (event, detail) => events.push(`${event} ${JSON.stringify(detail)}`),
    });
    assert.ok(result.ok);
    assert.equal(result.returnTo, "/app/work");
    assert.equal(result.user.sub, "google:g-111");
    assert.deepEqual(await readSessionToken(result.sessionToken, SECRET), result.user);

    // PKCE verifier + redirect URI were sent; secrets/codes never logged.
    assert.equal(calls[0]!.get("code_verifier"), txn.codeVerifier);
    assert.equal(calls[0]!.get("redirect_uri"), redirectUri);
    assert.equal(calls[0]!.get("grant_type"), "authorization_code");
    const logged = events.join("\n");
    for (const secret of ["auth-code", "ya29.secret", "shh", token]) {
      assert.ok(!logged.includes(secret), `log leaked ${secret}`);
    }
  });

  it("rejects a mismatched state and logs a security event", async () => {
    const { cookie } = await setup();
    const events: string[] = [];
    const { fetchImpl, calls } = tokenEndpoint(() => Response.json({}));
    const result = await completeGoogleLogin({
      params: new URLSearchParams({ code: "c", state: "forged" }),
      txnCookie: cookie,
      config,
      redirectUri,
      secret: SECRET,
      fetchImpl,
      jwks,
      store: memoryStore().store,
      log: (event) => events.push(event),
    });
    assert.deepEqual(result, { ok: false, error: "invalid_state" });
    assert.equal(calls.length, 0);
    assert.ok(events.includes("security.google_oauth_state_mismatch"));
  });

  it("rejects a callback with no transaction cookie", async () => {
    const result = await completeGoogleLogin({
      params: new URLSearchParams({ code: "c", state: "s" }),
      txnCookie: undefined,
      config,
      redirectUri,
      secret: SECRET,
      jwks,
      store: memoryStore().store,
    });
    assert.equal(result.ok, false);
    assert.equal(!result.ok && result.error, "invalid_state");
  });

  it("maps a cancelled consent screen to access_denied", async () => {
    const { cookie } = await setup("/app/flows");
    const result = await completeGoogleLogin({
      params: new URLSearchParams({ error: "access_denied" }),
      txnCookie: cookie,
      config,
      redirectUri,
      secret: SECRET,
      jwks,
      store: memoryStore().store,
    });
    assert.deepEqual(result, { ok: false, error: "access_denied", returnTo: "/app/flows" });
    assert.ok(loginErrorMessage("access_denied"));
  });

  it("surfaces a retryable error when the token endpoint fails or times out", async () => {
    for (const respond of [
      () => new Response("boom", { status: 500 }),
      () => {
        throw Object.assign(new Error("timed out"), { name: "TimeoutError" });
      },
    ]) {
      const { txn, cookie } = await setup();
      const { fetchImpl } = tokenEndpoint(respond);
      const result = await completeGoogleLogin({
        params: new URLSearchParams({ code: "c", state: txn.state }),
        txnCookie: cookie,
        config,
        redirectUri,
        secret: SECRET,
        fetchImpl,
        jwks,
        store: memoryStore().store,
      });
      assert.equal(result.ok, false);
      assert.equal(!result.ok && result.error, "token_exchange_failed");
    }
  });

  it("rejects an unverified Google email", async () => {
    const { txn, cookie } = await setup();
    const token = await idToken({ email_verified: false });
    const { fetchImpl } = tokenEndpoint(() => Response.json({ id_token: token }));
    const { store, identities } = memoryStore();
    const result = await completeGoogleLogin({
      params: new URLSearchParams({ code: "c", state: txn.state }),
      txnCookie: cookie,
      config,
      redirectUri,
      secret: SECRET,
      fetchImpl,
      jwks,
      store,
    });
    assert.equal(!result.ok && result.error, "email_unverified");
    assert.equal(identities.size, 0);
  });
});
