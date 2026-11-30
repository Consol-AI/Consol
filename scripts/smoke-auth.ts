/**
 * Login gate over HTTP, against a running server started WITHOUT
 * CONSOL_DEMO_AUTH (e.g. `npm run build && npm start`, or `npm run dev`):
 *
 *   1. Signed-out GETs on /app/** redirect to /login?returnTo=<path+query>.
 *   2. Signed-out /api/** calls return 401 {"error":"unauthorized"}.
 *   3. Public pages (/, /login, /api/health) stay reachable.
 *   4. A session cookie gets in; after POST /api/auth/logout, /app redirects again.
 *
 *   SMOKE_BASE_URL=http://127.0.0.1:43123 npm run smoke:auth
 *
 * Step 4 mints a session with this process's CONSOL_SESSION_SECRET (or the
 * dev fallback), so run it with the same secret as the server.
 */
import { createSessionToken, SESSION_COOKIE } from "../src/lib/google-auth/session";

const BASE = (process.env.SMOKE_BASE_URL || "http://127.0.0.1:43123").replace(/\/$/, "");

function check(label: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}`);
  if (!ok) {
    if (detail !== undefined) console.error(detail);
    throw new Error(`auth smoke failed: ${label}`);
  }
}

function hit(path: string, init: RequestInit = {}) {
  return fetch(`${BASE}${path}`, { redirect: "manual", ...init });
}

async function expectLoginRedirect(path: string, cookie?: string) {
  const res = await hit(path, cookie ? { headers: { cookie } } : {});
  const location = res.headers.get("location") ?? "";
  const target = new URL(location || "/", BASE);
  check(
    `GET ${path} → login (returnTo kept)`,
    [302, 303, 307, 308].includes(res.status) &&
      target.pathname === "/login" &&
      target.searchParams.get("returnTo") === path,
    { status: res.status, location },
  );
}

async function expectUnauthorized(path: string, method: string, body?: string) {
  const res = await hit(path, {
    method,
    body,
    headers: body ? { "content-type": "application/json" } : undefined,
  });
  const json = (await res.json().catch(() => null)) as { error?: string } | null;
  check(`${method} ${path} → 401`, res.status === 401 && json?.error === "unauthorized", {
    status: res.status,
    json,
  });
}

async function main() {
  // 1. Protected pages.
  for (const path of ["/app", "/app/work/wi_missing", "/app/flows/edit/f_missing", "/app/knowledge?q=x&tag=y"]) {
    await expectLoginRedirect(path);
  }

  // 2. Protected API.
  await expectUnauthorized("/api/chat", "POST", "{}");
  await expectUnauthorized("/api/work/activity", "GET");
  await expectUnauthorized("/api/proposals/p_missing", "GET");
  await expectUnauthorized("/api/proposals/p_missing/confirm", "POST", "{}");
  await expectUnauthorized("/api/teammates/nobody/chat", "POST", "{}");

  // Server action call shape (POST + Next-Action) on an app page.
  const action = await hit("/app", { method: "POST", headers: { "next-action": "deadbeef" } });
  check("server action POST /app → 401", action.status === 401, action.status);

  // 3. Public pages.
  for (const path of ["/", "/login", "/login?signed_out=1", "/login?error=access_denied", "/api/health"]) {
    const res = await hit(path);
    check(`GET ${path} stays public`, res.status === 200, res.status);
  }

  // 4. Session in, logout, session out.
  const token = await createSessionToken({
    sub: "google:smoke-auth",
    email: "smoke-auth@example.com",
    name: "Smoke Auth",
    provider: "google",
  });
  const cookie = `${SESSION_COOKIE}=${token}`;
  const signedIn = await hit("/api/work/activity", { headers: { cookie } });
  check("session cookie passes the gate", signedIn.status !== 401, signedIn.status);

  const logout = await hit("/api/auth/logout", { method: "POST", headers: { cookie } });
  const cleared = logout.headers.get("set-cookie") ?? "";
  check(
    "logout clears the session cookie",
    cleared.includes(`${SESSION_COOKIE}=`) && /max-age=0|expires=thu, 01 jan 1970/i.test(cleared),
    cleared,
  );
  // The browser drops the cookie; the next visit has none.
  await expectLoginRedirect("/app");

  console.log("auth smoke: ok");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
