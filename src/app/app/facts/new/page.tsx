import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { FactEditor } from "@/components/facts/fact-editor";
import { requirePageViewer } from "@/lib/auth";

export default async function NewFactPage() {
  await requirePageViewer();

  return (
    <div className="mx-auto w-full max-w-[760px] space-y-5 px-5 py-6 md:px-8 md:py-8">
      <div>
        <Link
          href="/app/facts"
          className="inline-flex items-center gap-1.5 text-[12px] text-[var(--console-faint)] transition hover:text-[var(--console-accent)]"
        >
          <ArrowLeft className="size-3" />
          Facts
        </Link>
        <h1 className="mt-2 text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
          New fact
        </h1>
        <p className="mt-1 text-[13px] text-[var(--console-muted)]">
          Name the figure, define what it means, and choose how it gets its
          value.
        </p>
      </div>
      <FactEditor />
    </div>
  );
}
