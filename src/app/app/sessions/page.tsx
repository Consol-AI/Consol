import Link from "next/link";
import { Plus } from "lucide-react";
import { SessionRow } from "@/components/session-nav";
import { buttonVariants } from "@/components/ui/button";
import { requirePageViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { listTopicSessions } from "@/lib/sessions";
import { cn } from "@/lib/utils";

export default async function SessionsPage({
  searchParams,
}: {
  searchParams: Promise<{ archived?: string }>;
}) {
  const viewer = await requirePageViewer();
  const { archived } = await searchParams;
  const showArchived = archived === "1";
  const org = await ensureWorkspace(viewer);
  const sessions = await listTopicSessions({
    organizationId: org.id,
    viewerSub: viewer.sub,
    archived: showArchived,
  });

  const tab = (active: boolean) =>
    cn(
      "rounded-md px-2.5 py-1 text-[12px] transition-colors",
      active
        ? "bg-accent font-medium text-accent-foreground"
        : "text-muted-foreground hover:bg-muted hover:text-foreground",
    );

  return (
    <div className="mx-auto w-full max-w-[760px] space-y-5 px-5 py-6 md:px-7 md:py-7">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[18px] font-semibold tracking-tight text-foreground">
            Topic deep-work
          </h1>
          <p className="mt-1 text-[12px] text-muted-foreground">
            Focused Forge threads that inherit the Workspace Room&apos;s Context
            Picture. Shared discussion lives in the{" "}
            <Link href="/app/room" className="text-primary hover:underline">
              Room
            </Link>
            .
          </p>
        </div>
        <Link
          href="/app/sessions/new"
          className={cn(buttonVariants({ size: "sm" }), "shrink-0")}
        >
          <Plus className="size-3.5" aria-hidden />
          New topic
        </Link>
      </div>

      <div className="flex gap-1 rounded-md border border-border bg-card p-1">
        <Link href="/app/sessions" className={tab(!showArchived)}>
          Active
        </Link>
        <Link href="/app/sessions?archived=1" className={tab(showArchived)}>
          Archived
        </Link>
      </div>

      {sessions.length === 0 ? (
        <p className="rounded-lg border border-border bg-card px-4 py-8 text-center text-[12px] text-muted-foreground">
          {showArchived
            ? "No archived sessions."
            : "No sessions yet. Start one to chat with Forge."}
        </p>
      ) : (
        <ul className="flex flex-col gap-0.5 rounded-lg border border-border bg-card p-1.5">
          {sessions.map((session) => (
            <li key={session.id}>
              <SessionRow
                variant="list"
                active={false}
                session={{
                  id: session.id,
                  title: session.title,
                  last_message_at: session.last_message_at,
                  archived: Boolean(session.archived_at),
                }}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
