import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

function stateSecret(): string {
  return (
    process.env.CONNECTOR_TOKEN_SECRET?.trim() ||
    process.env.GITHUB_CLIENT_SECRET?.trim() ||
    process.env.GOOGLE_CLIENT_SECRET?.trim() ||
    "consol-dev-oauth-state"
  );
}

export type OauthStatePayload = {
  orgId: string;
  userSub: string;
  nonce: string;
  exp: number;
  returnTo?: string;
  /** Connector the state was issued for; callbacks must check it. */
  provider?: string;
  /** Access mode requested (connector framework: read | readwrite). */
  mode?: string;
};

/** Signed, short-lived state for connector OAuth redirects. */
export function createOauthState(input: {
  orgId: string;
  userSub: string;
  returnTo?: string;
  provider?: string;
  mode?: string;
}): string {
  const payload: OauthStatePayload = {
    orgId: input.orgId,
    userSub: input.userSub,
    nonce: randomBytes(16).toString("hex"),
    exp: Date.now() + 10 * 60 * 1000,
    returnTo: input.returnTo,
    provider: input.provider,
    mode: input.mode,
  };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const sig = createHmac("sha256", stateSecret())
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

export function parseOauthState(state: string): OauthStatePayload {
  const [body, sig] = state.split(".");
  if (!body || !sig) throw new Error("Invalid OAuth state");
  const expected = createHmac("sha256", stateSecret())
    .update(body)
    .digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error("Invalid OAuth state signature");
  }
  const payload = JSON.parse(
    Buffer.from(body, "base64url").toString("utf8"),
  ) as OauthStatePayload;
  if (!payload.orgId || !payload.userSub || !payload.exp) {
    throw new Error("Malformed OAuth state");
  }
  if (Date.now() > payload.exp) {
    throw new Error("OAuth state expired");
  }
  return payload;
}
