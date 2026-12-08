import type { ReactNode } from "react";
import { BrandLogoTile, type BrandKey } from "@/components/brand-logo";
import { cn } from "@/lib/utils";

export type StatusTone = "ready" | "warn" | "muted";

const TONE_CLASSES: Record<StatusTone, string> = {
  ready: "bg-[var(--console-accent-soft)] text-[var(--console-accent)]",
  warn: "bg-amber-50 text-amber-800",
  muted: "bg-[var(--console-panel)] text-[var(--console-muted)]",
};

/** The one status pill used across the Models page. */
export function StatusBadge({
  tone,
  children,
}: {
  tone: StatusTone;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium",
        TONE_CLASSES[tone],
      )}
    >
      {children}
    </span>
  );
}

/**
 * Card shell: logo tile · title · one-line description · one badge, then a
 * stack of rows separated by dividers.
 */
export function SettingsCard({
  id,
  brand,
  title,
  description,
  badge,
  children,
}: {
  id?: string;
  brand: BrandKey;
  title: string;
  description: ReactNode;
  badge?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section
      id={id}
      className="scroll-mt-6 overflow-hidden rounded-xl bg-[var(--console-surface)] shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]"
    >
      <header className="flex items-start gap-3 px-4 py-3">
        <span className="mt-0.5">
          <BrandLogoTile brand={brand} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[14px] font-semibold tracking-tight text-[var(--console-ink)]">
            {title}
          </h3>
          <p className="mt-0.5 text-[12px] text-[var(--console-muted)]">
            {description}
          </p>
        </div>
        {badge}
      </header>
      {children ? (
        <div className="divide-y divide-[var(--console-line)] border-t border-[var(--console-line)]">
          {children}
        </div>
      ) : null}
    </section>
  );
}

/** A row inside a SettingsCard body. */
export function SettingsRow({
  title,
  badge,
  children,
}: {
  title: ReactNode;
  badge?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="space-y-2 px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[13px] font-medium text-[var(--console-ink)]">
          {title}
        </p>
        {badge}
      </div>
      {children}
    </div>
  );
}

/** Section label + optional intro, used for "Text models" / "Coding agents". */
export function SettingsSection({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
          {title}
        </h2>
        {intro ? (
          <div className="mt-1 text-[12px] text-[var(--console-muted)]">
            {intro}
          </div>
        ) : null}
      </div>
      {children}
    </section>
  );
}
