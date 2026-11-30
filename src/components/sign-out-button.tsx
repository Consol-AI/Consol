import { LogOut } from "lucide-react";
import { cn } from "@/lib/utils";

/** Plain form POST so sign-out works without client JS and resists CSRF-by-link. */
export function SignOutButton({ className }: { className?: string }) {
  return (
    <form action="/api/auth/logout" method="post">
      <button
        type="submit"
        title="Sign out"
        aria-label="Sign out"
        className={cn(
          "grid size-7 place-items-center rounded-md text-[var(--console-faint)] transition hover:bg-white/70 hover:text-[var(--console-ink)]",
          className,
        )}
      >
        <LogOut className="size-[14px]" aria-hidden />
      </button>
    </form>
  );
}
