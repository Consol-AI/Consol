import Link from "next/link";
import { requirePageViewer } from "@/lib/auth";

/** Gmail connector stub — required by the Win partners pack; OAuth lands later. */
export default async function GmailConnectorPage() {
  await requirePageViewer();
  return (
    <div className="mx-auto flex w-full max-w-lg flex-col gap-4 px-5 py-10">
      <p className="text-[12px] text-[var(--console-faint)]">
        <Link href="/app/connectors" className="hover:underline">
          Connectors
        </Link>
        {" / "}
        Gmail
      </p>
      <h1 className="text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
        Gmail
      </h1>
      <p className="text-[13px] leading-relaxed text-[var(--console-muted)]">
        Approve-and-send outreach from your workspace mailbox is coming soon.
        You can still activate the <strong>Win partners / suppliers</strong>{" "}
        pack today: drafts and human approval work without sending.
      </p>
      <Link
        href="/app"
        className="inline-flex h-8 w-fit items-center rounded-md bg-primary px-3 text-[12px] text-primary-foreground hover:bg-[var(--console-accent-hover)]"
      >
        Back to Home
      </Link>
    </div>
  );
}
