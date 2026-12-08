import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ConnectorLogoTile } from "@/components/connector-logo";
import { requirePageViewer } from "@/lib/auth";

/** Gmail connector stub — required by the Win partners pack; OAuth lands later. */
export default async function GmailConnectorPage() {
  await requirePageViewer();
  return (
    <div className="mx-auto w-full max-w-[720px] space-y-6 px-5 py-6 md:px-8 md:py-8">
      <div>
        <Link
          href="/app/connectors"
          className="inline-flex items-center gap-1.5 text-[12px] text-[var(--console-faint)] transition hover:text-[var(--console-accent)]"
        >
          <ArrowLeft className="size-3" />
          Connectors
        </Link>
        <div className="mt-3 flex items-center gap-3">
          <ConnectorLogoTile connectorKey="gmail" size="lg" />
          <h1 className="text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
            Gmail
          </h1>
        </div>
        <p className="mt-1 max-w-xl text-[13px] leading-relaxed text-[var(--console-muted)]">
          Approve-and-send outreach from your workspace mailbox is coming soon.
          You can still activate the <strong>Win partners / suppliers</strong>{" "}
          pack today: drafts and human approval work without sending.
        </p>
      </div>
      <Link
        href="/app"
        className="inline-flex h-8 w-fit items-center rounded-md bg-primary px-3 text-[12px] text-primary-foreground hover:bg-[var(--console-accent-hover)]"
      >
        Back to Home
      </Link>
    </div>
  );
}
