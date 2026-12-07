import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { ConnectorLogoTile } from "@/components/connector-logo";
import type {
  ConnectorCategory,
  ConnectorDefinition,
} from "@/lib/integrations/catalog";
import { cn } from "@/lib/utils";

export type ConnectorStatus = {
  connected: boolean;
  /** How the connection is made, e.g. "GitHub account" or "Cursor CLI". */
  via: string;
  account: string | null;
};

type Props = {
  groups: { category: ConnectorCategory; connectors: ConnectorDefinition[] }[];
  statuses: Partial<Record<string, ConnectorStatus>>;
};

export function ConnectorsCatalog({ groups, statuses }: Props) {
  const all = groups.flatMap((g) => g.connectors);
  const connectedCount = all.filter((c) => statuses[c.key]?.connected).length;
  const availableCount = all.filter((c) => c.available).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="px-5 py-5 md:px-8 md:py-6">
        <div className="animate-rise mx-auto flex max-w-[880px] flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[12px] text-[var(--console-faint)]">
              Integrations
            </p>
            <h1 className="mt-0.5 text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
              Connectors
            </h1>
            <p className="mt-1 max-w-xl text-[13px] text-[var(--console-muted)]">
              Connect the tools your team already uses so flows can open pull
              requests, hand work to coding agents, read search performance, and
              keep everyone informed.
            </p>
          </div>
          <p className="text-[12px] text-[var(--console-faint)]">
            <span className="font-medium text-[var(--console-ink)]">
              {connectedCount}
            </span>{" "}
            of {availableCount} connected
          </p>
        </div>
      </header>

      <div className="flex-1 overflow-auto px-5 pb-10 md:px-8">
        <div className="animate-rise-delay mx-auto flex max-w-[880px] flex-col gap-8">
          {groups.map(({ category, connectors }) => (
            <section key={category.key} aria-labelledby={`cat-${category.key}`}>
              <div className="mb-3">
                <h2
                  id={`cat-${category.key}`}
                  className="text-[13px] font-semibold text-[var(--console-ink)]"
                >
                  {category.name}
                </h2>
                <p className="mt-0.5 text-[12px] text-[var(--console-muted)]">
                  {category.description}
                </p>
              </div>
              <ul className="grid gap-3 sm:grid-cols-2">
                {connectors.map((connector) => (
                  <li key={connector.key} className="flex">
                    <ConnectorCard
                      connector={connector}
                      status={statuses[connector.key]}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

function ConnectorCard({
  connector,
  status,
}: {
  connector: ConnectorDefinition;
  status?: ConnectorStatus;
}) {
  const connected = Boolean(status?.connected);

  const body = (
    <>
      <div className="flex items-start gap-3">
        <ConnectorLogoTile connectorKey={connector.key} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <h3 className="truncate text-[14px] font-semibold tracking-tight text-[var(--console-ink)]">
              {connector.name}
            </h3>
            <StatusPill available={connector.available} connected={connected} />
          </div>
          <p className="mt-1 text-[12px] leading-relaxed text-[var(--console-muted)]">
            {connector.description}
          </p>
        </div>
      </div>

      <ul className="mb-4 mt-3 flex flex-wrap gap-1.5">
        {connector.capabilities.map((capability) => (
          <li
            key={capability}
            className="rounded-md bg-[var(--console-panel)] px-1.5 py-0.5 text-[11px] text-[var(--console-muted)]"
          >
            {capability}
          </li>
        ))}
      </ul>

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--console-line)] pt-3 text-[12px]">
        {!connector.available ? (
          <span className="text-[var(--console-faint)]">Not yet available</span>
        ) : connected && status ? (
          <span className="min-w-0 truncate text-[var(--console-muted)]">
            Via {status.via}
            {status.account ? (
              <span className="text-[var(--console-ink)]">
                {" "}
                · {status.account}
              </span>
            ) : null}
          </span>
        ) : (
          <span className="text-[var(--console-faint)]">Not connected</span>
        )}
        {connector.available ? (
          <span className="inline-flex shrink-0 items-center gap-1 font-medium text-[var(--console-ink)] transition group-hover:text-[var(--console-accent)]">
            {connected ? "Manage" : "Connect"}
            <ArrowUpRight className="size-3.5" aria-hidden />
          </span>
        ) : null}
      </div>
    </>
  );

  const cardClass =
    "flex w-full flex-col gap-0 rounded-xl bg-[var(--console-surface)] p-4 shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]";

  if (!connector.available) {
    return (
      <div className={cn(cardClass, "opacity-75")} aria-disabled>
        {body}
      </div>
    );
  }

  return (
    <Link
      href={connector.href}
      className={cn(
        cardClass,
        "group transition hover:ring-[var(--console-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--console-accent)]",
      )}
    >
      {body}
    </Link>
  );
}

function StatusPill({
  available,
  connected,
}: {
  available: boolean;
  connected: boolean;
}) {
  if (!available) {
    return (
      <span className="shrink-0 rounded-md bg-[var(--console-panel)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--console-muted)]">
        Coming soon
      </span>
    );
  }
  if (connected) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--console-accent-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--console-accent)]">
        <span className="size-1.5 rounded-full bg-current" aria-hidden />
        Connected
      </span>
    );
  }
  return null;
}
