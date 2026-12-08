"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Signed-out state for workspace pages; sends people to /login and back here afterwards. */
export function SignInRequired() {
  const pathname = usePathname() || "/app";
  const href = `/login?returnTo=${encodeURIComponent(pathname)}`;
  return (
    <div className="m-6 rounded-xl bg-[var(--console-surface)] p-8 text-center shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)] md:m-10">
      <h1 className="text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
        Sign in required
      </h1>
      <p className="mt-2 text-[13px] text-[var(--console-muted)]">
        Sign in to open your workspace.
      </p>
      <Link
        href={href}
        className="mt-5 inline-flex items-center rounded-md bg-primary px-5 py-2 text-[13px] font-medium text-primary-foreground transition hover:bg-[var(--console-accent-hover)]"
      >
        Sign in
      </Link>
    </div>
  );
}
