import Link from "next/link";
import { Plus } from "lucide-react";
import { SessionRow } from "@/components/session-nav";
import { SignInRequired } from "@/components/sign-in-required";
import { getViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { listChatSessions } from "@/lib/sessions";
import { cn } from "@/lib/utils";

export default async function SessionsPage({
  searchParams,
}: {
  searchParams: Promise<{ archived?: string }>;
}) {
  const viewer = await getViewer();
  if (!viewer) return <SignInRequired />;
  const { archived } = await searchParams;
  const showArchived = archived === "1";
  const org = await ensureWorkspace(viewer);
  const sessions = await listChatSessions({
    organizationId: org.id,
    viewerSub: viewer.sub,
    archived: showArchived,
  });

  const tab = (active: boolean) =>
    cn(
      "rounded-md px-2.5 py-1 text-[12px] transition",
      active
        ? "bg-white font-medium text-[var(--console-ink)] ring-1 ring-[var(--console-line)]"
        : "text-[var(--console-muted)] hover:text-[var(--console-ink)]",
    );

  return (
    <div className="mx-auto w-full max-w-[760px] space-y-5 px-5 py-6 md:px-8 md:py-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
            Sessions
          </h1>
          <p className="mt-1 text-[12px] text-[var(--console-muted)]">
            Each session is its own chat with Forge, with its own history and
            work proposals.
          </p>
        </div>
        <Link
          href="/app/sessions/new"
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-[var(--console-ink)] px-3 text-[12px] text-white hover:bg-[var(--console-accent)]"
        >
          <Plus className="size-3.5" aria-hidden />
          New session
        </Link>
      </div>

      <div className="flex gap-1">
        <Link href="/app/sessions" className={tab(!showArchived)}>
          Active
        </Link>
        <Link href="/app/sessions?archived=1" className={tab(showArchived)}>
          Archived
        </Link>
      </div>

      {sessions.length === 0 ? (
        <p className="rounded-xl bg-[var(--console-surface)] px-4 py-8 text-center text-[12px] text-[var(--console-muted)] ring-1 ring-[var(--console-line)]">
          {showArchived
            ? "No archived sessions."
            : "No sessions yet. Start one to chat with Forge."}
        </p>
      ) : (
        <ul className="flex flex-col gap-1 rounded-xl bg-[var(--console-surface)] p-1.5 ring-1 ring-[var(--console-line)]">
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
