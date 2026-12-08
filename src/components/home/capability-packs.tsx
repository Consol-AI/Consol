"use client";

import Link from "next/link";
import { useActionState } from "react";
import {
  ArrowRight,
  BarChart3,
  Handshake,
  Rocket,
  Search,
  AlertTriangle,
} from "lucide-react";
import {
  activatePackAction,
  type ActivatePackState,
} from "@/app/pack-actions";
import { Button } from "@/components/ui/button";
import type { PackStatus } from "@/lib/packs/types";

const CATEGORY_ICON = {
  growth: Search,
  partnerships: Handshake,
  product: Rocket,
  insights: BarChart3,
} as const;

const initial: ActivatePackState = {};

function PackCard({ status }: { status: PackStatus }) {
  const { pack, activated, blocked, missingConnectors } = status;
  const Icon = CATEGORY_ICON[pack.category] ?? Rocket;
  const [state, action, pending] = useActionState(activatePackAction, initial);

  return (
    <li
      className="flex h-full flex-col gap-3 rounded-md border border-border bg-background px-4 py-3.5"
      data-testid={`pack-card-${pack.id}`}
      data-activated={activated ? "true" : "false"}
      data-blocked={blocked ? "true" : "false"}
    >
      <div className="flex items-start gap-2.5">
        <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-foreground">
            {pack.outcome}
          </p>
          <p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">
            {pack.summary}
          </p>
        </div>
      </div>

      {blocked && missingConnectors.length > 0 ? (
        <p className="flex items-start gap-1.5 text-[11px] text-amber-800">
          <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden />
          <span>
            Needs{" "}
            {missingConnectors.map((c, i) => (
              <span key={c.key}>
                {i > 0 ? ", " : ""}
                <Link
                  href={c.href}
                  className="underline underline-offset-2 hover:text-amber-950"
                >
                  {c.name}
                  {!c.available ? " (soon)" : ""}
                </Link>
              </span>
            ))}
            . You can still activate and draft work.
          </span>
        </p>
      ) : null}

      {state.error ? (
        <p className="text-[12px] text-destructive" role="alert">
          {state.error}
        </p>
      ) : null}

      <form action={action} className="mt-auto">
        <input type="hidden" name="packId" value={pack.id} />
        <Button
          type="submit"
          size="sm"
          variant={activated ? "outline" : "default"}
          disabled={pending}
          className="w-full"
        >
          {pending
            ? "Starting…"
            : activated
              ? "Open with Forge"
              : "Get help with this"}
          <ArrowRight className="size-3.5" aria-hidden />
        </Button>
      </form>
    </li>
  );
}

/** Outcome-first pairing: activate a pack without knowing SEO/eng jargon. */
export function CapabilityPacksSection({
  statuses,
}: {
  statuses: PackStatus[];
}) {
  return (
    <section
      id="capability-packs"
      className="animate-rise-delay scroll-mt-6 rounded-lg border border-border bg-card px-5 py-6"
      data-testid="capability-packs"
    >
      <h2 className="text-[15px] font-semibold text-foreground">
        Get help with…
      </h2>
      <p className="mt-1 text-[12px] text-muted-foreground">
        Pick a business outcome. Consol pairs you with a specialist teammate,
        a guided flow, and playbooks — you confirm before anything runs.
      </p>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {statuses.map((status) => (
          <PackCard key={status.pack.id} status={status} />
        ))}
      </ul>
    </section>
  );
}
