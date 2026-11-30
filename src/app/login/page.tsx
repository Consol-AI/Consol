import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BrandMark } from "@/components/brand-mark";
import { getViewer, hasAppSession } from "@/lib/auth";
import { githubLoginConfigured } from "@/lib/github-auth/oauth";
import { loginErrorMessage } from "@/lib/google-auth/errors";
import { googleOAuthConfigured, safeReturnTo } from "@/lib/google-auth/oidc";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false, follow: false },
};

/** Google "G" mark, per Google Identity branding guidelines. */
function GoogleMark() {
  return (
    <svg aria-hidden viewBox="0 0 48 48" className="size-[18px]">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

/** GitHub Invertocat mark, per GitHub logo guidelines. */
function GithubMark() {
  return (
    <svg aria-hidden viewBox="0 0 16 16" fill="currentColor" className="size-[18px]">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string; error?: string; signed_out?: string }>;
}) {
  const params = await searchParams;
  const returnTo = safeReturnTo(params.returnTo);

  // Already signed in with Google/GitHub → skip the page. (Cursor / demo
  // viewers can still use this page to switch to an app session.)
  const viewer = await getViewer();
  if (hasAppSession(viewer) && !params.error) {
    redirect(returnTo);
  }

  const error = loginErrorMessage(params.error);
  const googleConfigured = googleOAuthConfigured();
  const githubConfigured = githubLoginConfigured();
  const returnToParam = `returnTo=${encodeURIComponent(returnTo)}`;
  const googleHref = `/api/auth/google?${returnToParam}`;
  const githubHref = `/api/auth/github?${returnToParam}`;

  return (
    <main className="flex min-h-screen items-center justify-center bg-zinc-50 px-6 py-16 text-zinc-950">
      <div className="w-full max-w-sm">
        <Link href="/" className="mx-auto flex w-fit items-center gap-2 text-[17px] font-semibold tracking-tight">
          <BrandMark />
          Consol
        </Link>
        <div className="mt-8 rounded-2xl border border-zinc-200 bg-white p-8 shadow-[0_24px_60px_-30px_rgb(24_24_27/0.25)]">
          <h1 className="text-center text-xl font-semibold tracking-tight">
            Sign in to Consol
          </h1>
          <p className="mt-2 text-center text-sm text-zinc-500">
            Open your workspace in one click.
          </p>

          {params.signed_out && !error ? (
            <p role="status" className="mt-6 rounded-lg bg-zinc-100 px-3 py-2 text-sm text-zinc-700">
              You&apos;ve been signed out.
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="mt-6 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">
              {error}
            </p>
          ) : null}

          {/* Plain anchors: the route handlers issue full-page redirects to the provider. */}
          {googleConfigured ? (
            <a
              href={googleHref}
              className="mt-6 flex h-10 w-full items-center justify-center gap-3 rounded-full border border-[#747775] bg-white px-4 text-sm font-medium text-[#1F1F1F] transition hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
            >
              <GoogleMark />
              Continue with Google
            </a>
          ) : null}
          {githubConfigured ? (
            <a
              href={githubHref}
              className={`${googleConfigured ? "mt-3" : "mt-6"} flex h-10 w-full items-center justify-center gap-3 rounded-full bg-[#24292f] px-4 text-sm font-medium text-white transition hover:bg-[#32383f] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500`}
            >
              <GithubMark />
              Continue with GitHub
            </a>
          ) : null}
          {!googleConfigured && !githubConfigured ? (
            <p className="mt-6 text-center text-sm text-zinc-500">
              No sign-in provider is configured. Set{" "}
              <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs">GOOGLE_CLIENT_ID</code>{" "}
              /{" "}
              <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs">GOOGLE_CLIENT_SECRET</code>{" "}
              or{" "}
              <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs">GITHUB_LOGIN_CLIENT_ID</code>{" "}
              /{" "}
              <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs">GITHUB_LOGIN_CLIENT_SECRET</code>.
            </p>
          ) : null}
        </div>
      </div>
    </main>
  );
}
