import Link from "next/link";
import { StartAiMeetingForm } from "@/components/start-ai-meeting-form";
import { requirePageViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";

export default async function StartAiMeetingPage() {
  const viewer = await requirePageViewer();
  await ensureWorkspace(viewer);

  return (
    <div className="mx-auto w-full max-w-[720px] px-5 py-6 md:px-8 md:py-8">
      <div className="animate-rise">
        <p className="text-[12px] text-[var(--console-faint)]">
          <Link
            href="/app/work"
            className="transition hover:text-[var(--console-accent)]"
          >
            Work
          </Link>
          <span className="mx-1.5">/</span>
          AI meeting
        </p>
        <h1 className="mt-1 text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
          Start an AI meeting
        </h1>
        <p className="mt-1 text-[13px] text-[var(--console-muted)]">
          Open a check-in now to walk topics, leave notes, then go ahead or send
          the AI back to work.
        </p>
      </div>

      <div className="animate-rise-delay mt-5">
        <StartAiMeetingForm />
      </div>
    </div>
  );
}
