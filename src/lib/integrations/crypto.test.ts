import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  decryptSecret,
  encryptSecret,
  requiresConnectorEncryptionSecret,
  type CryptoEnv,
} from "@/lib/integrations/crypto";

const SECRET: CryptoEnv = { CONNECTOR_TOKEN_SECRET: "test-connector-secret" };
const GITHUB_ONLY: CryptoEnv = { GITHUB_CLIENT_SECRET: "gh-client-secret" };
const LOCAL: CryptoEnv = { NODE_ENV: "development" };
const PROD: CryptoEnv = { NODE_ENV: "production" };
const VERCEL: CryptoEnv = { VERCEL: "1" };
const RAILWAY: CryptoEnv = { RAILWAY_ENVIRONMENT: "production" };

describe("requiresConnectorEncryptionSecret", () => {
  it("is false for local/dev without host markers", () => {
    assert.equal(requiresConnectorEncryptionSecret({}), false);
    assert.equal(requiresConnectorEncryptionSecret(LOCAL), false);
  });

  it("is true for production, Vercel, and Railway", () => {
    assert.equal(requiresConnectorEncryptionSecret(PROD), true);
    assert.equal(requiresConnectorEncryptionSecret(VERCEL), true);
    assert.equal(requiresConnectorEncryptionSecret(RAILWAY), true);
  });
});

describe("encryptSecret / decryptSecret", () => {
  it("uses AES when CONNECTOR_TOKEN_SECRET is set", () => {
    const sealed = encryptSecret("tok-abc", SECRET);
    assert.equal(sealed.startsWith("v1."), true);
    assert.equal(sealed.startsWith("plain."), false);
    assert.equal(decryptSecret(sealed, SECRET), "tok-abc");
  });

  it("falls back to GITHUB_CLIENT_SECRET when connector secret is unset", () => {
    const sealed = encryptSecret("tok-gh", GITHUB_ONLY);
    assert.equal(sealed.startsWith("v1."), true);
    assert.equal(decryptSecret(sealed, GITHUB_ONLY), "tok-gh");
  });

  it("allows plain.* fallback in local/dev without secrets", () => {
    const sealed = encryptSecret("dev-token", LOCAL);
    assert.equal(sealed.startsWith("plain."), true);
    assert.equal(decryptSecret(sealed, LOCAL), "dev-token");
  });

  it("never writes plain.* in production-like environments", () => {
    for (const env of [PROD, VERCEL, RAILWAY]) {
      assert.throws(
        () => encryptSecret("must-not-store", env),
        /CONNECTOR_TOKEN_SECRET/,
      );
    }
  });

  it("still encrypts in production when a secret is configured", () => {
    const env: CryptoEnv = { ...PROD, CONNECTOR_TOKEN_SECRET: "prod-secret" };
    const sealed = encryptSecret("live-token", env);
    assert.equal(sealed.startsWith("v1."), true);
    assert.equal(decryptSecret(sealed, env), "live-token");
  });

  it("can still decrypt legacy plain.* payloads without a secret", () => {
    const legacy = encryptSecret("legacy", LOCAL);
    assert.equal(decryptSecret(legacy, PROD), "legacy");
  });
});
