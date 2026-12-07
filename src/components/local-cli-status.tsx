import { CheckCircle2, CircleDashed, Terminal } from "lucide-react";
import type { LocalCliProbe } from "@/lib/integrations/local-clis";

type Props = {
  probes: LocalCliProbe[];
};

export function LocalCliStatus({ probes }: Props) {
  if (probes.length === 0) return null;

  return (
    <section className="overflow-hidden rounded-xl bg-[var(--console-surface)] shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]">
      <header className="flex items-start gap-3 border-b border-[var(--console-line)] px-4 py-3">
        <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-[var(--console-panel)] text-[var(--console-ink)] ring-1 ring-[var(--console-line)]">
          <Terminal className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[14px] font-semibold tracking-tight text-[var(--console-ink)]">
            On this machine
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--console-muted)]">
            Command-line tools detected locally. When signed in, Consol can
            use them without a separate key.
          </p>
        </div>
      </header>

      <ul className="divide-y divide-[var(--console-line)]">
        {probes.map((probe) => (
          <li
            key={probe.key}
            className="flex items-start gap-3 px-4 py-3"
          >
            {probe.authenticated ? (
              <CheckCircle2
                className="mt-0.5 size-4 shrink-0 text-[var(--console-accent)]"
                aria-hidden
              />
            ) : (
              <CircleDashed
                className="mt-0.5 size-4 shrink-0 text-[var(--console-faint)]"
                aria-hidden
              />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[13px] font-medium text-[var(--console-ink)]">
                  {probe.name}
                </p>
                {probe.authenticated ? (
                  <span className="rounded-md bg-[var(--console-accent-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--console-accent)]">
                    Ready
                  </span>
                ) : probe.installed ? (
                  <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                    Sign-in needed
                  </span>
                ) : (
                  <span className="rounded-md bg-[var(--console-panel)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--console-muted)]">
                    Not installed
                  </span>
                )}
              </div>
              <p className="mt-1 text-[12px] text-[var(--console-muted)]">
                {probe.detail}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
