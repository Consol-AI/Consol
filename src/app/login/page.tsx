import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { BrandMark } from "@/components/brand-mark";
import { getViewer } from "@/lib/auth";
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

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string; error?: string; signed_out?: string }>;
}) {
  const params = await searchParams;
  const returnTo = safeReturnTo(params.returnTo);

  // Already signed in with Google → skip the page. (Cursor / demo viewers can
  // still use this page to switch to a Google session.)
  const viewer = await getViewer();
  if (viewer?.via === "google" && !params.error) {
    redirect(returnTo);
  }

  const error = loginErrorMessage(params.error);
  const configured = googleOAuthConfigured();
  const startHref = `/api/auth/google?returnTo=${encodeURIComponent(returnTo)}`;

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

          {configured ? (
            // Plain anchor: the route handler issues a full-page redirect to Google.
            <a
              href={startHref}
              className="mt-6 flex h-10 w-full items-center justify-center gap-3 rounded-full border border-[#747775] bg-white px-4 text-sm font-medium text-[#1F1F1F] transition hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
            >
              <GoogleMark />
              Continue with Google
            </a>
          ) : (
            <p className="mt-6 text-center text-sm text-zinc-500">
              Google sign-in isn&apos;t configured. Set{" "}
              <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs">GOOGLE_CLIENT_ID</code>{" "}
              and{" "}
              <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs">GOOGLE_CLIENT_SECRET</code>.
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
