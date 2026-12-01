"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import {
  Archive,
  ArchiveRestore,
  MoreHorizontal,
  Pencil,
  Plus,
} from "lucide-react";
import { NavPending } from "@/components/nav-pending";
import {
  archiveSessionAction,
  renameSessionAction,
} from "@/app/session-actions";
import { formatRelativeTime } from "@/lib/issues/stage-meta";
import { cn } from "@/lib/utils";

/** What the sidebar / list needs to show a session. */
export type SessionNavItem = {
  id: string;
  title: string;
  last_message_at: string;
  archived?: boolean;
};

export function sessionHref(id: string): string {
  return `/app/sessions/${id}`;
}

/** Active session id from the URL, or null (e.g. on /app/sessions/new). */
export function activeSessionId(pathname: string): string | null {
  const match = /^\/app\/sessions\/([^/]+)$/.exec(pathname);
  return match && match[1] !== "new" ? match[1] : null;
}

/** "Sessions" block in the desktop sidebar: + New, recent list, Show all. */
export function SidebarSessions({ sessions }: { sessions: SessionNavItem[] }) {
  const pathname = usePathname();
  const activeId = activeSessionId(pathname);
  const onNew = pathname === "/app/sessions/new";

  return (
    <div className="mt-4 flex min-h-0 flex-col gap-0.5">
      <div className="mb-1 flex items-center justify-between px-2.5">
        <p className="text-[10px] font-medium uppercase tracking-[0.08em] text-[var(--console-faint)]">
          Sessions
        </p>
        <Link
          href="/app/sessions"
          prefetch
          className="text-[10px] font-medium text-[var(--console-faint)] hover:text-[var(--console-accent)]"
        >
          Show all
        </Link>
      </div>
      <Link
        href="/app/sessions/new"
        prefetch
        className={cn(
          "flex items-center gap-2.5 rounded-md px-2.5 py-[7px] text-[13px] transition-colors",
          onNew
            ? "bg-white font-medium text-[var(--console-ink)] shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]"
            : "text-[var(--console-muted)] hover:bg-white/70 hover:text-[var(--console-ink)]",
        )}
      >
        <Plus
          className={cn(
            "size-[15px] shrink-0",
            onNew ? "text-[var(--console-accent)]" : "opacity-70",
          )}
          aria-hidden
        />
        New session
        <NavPending />
      </Link>
      {sessions.length === 0 ? (
        <p className="px-2.5 py-1.5 text-[11px] text-[var(--console-faint)]">
          No sessions yet.
        </p>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {sessions.map((session) => (
            <li key={session.id}>
              <SessionRow session={session} active={session.id === activeId} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * One session link with a kebab menu (rename / archive). `variant="list"`
 * is the roomier row used on /app/sessions.
 */
export function SessionRow({
  session,
  active,
  variant = "sidebar",
}: {
  session: SessionNavItem;
  active: boolean;
  variant?: "sidebar" | "list";
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(session.title);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const menuRef = useRef<HTMLDivElement>(null);

  function rename() {
    const next = title.trim();
    setEditing(false);
    if (!next || next === session.title) {
      setTitle(session.title);
      return;
    }
    startTransition(async () => {
      const result = await renameSessionAction(session.id, next);
      if (!result.ok) setError(result.error);
      router.refresh();
    });
  }

  function setArchived(archived: boolean) {
    setMenuOpen(false);
    startTransition(async () => {
      const result = await archiveSessionAction(session.id, archived);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      // Archiving the open session leaves it; start fresh instead.
      if (archived && activeSessionId(pathname) === session.id) {
        router.push("/app/sessions/new");
      }
      router.refresh();
    });
  }

  const isList = variant === "list";

  return (
    <div
      className={cn(
        "group relative flex items-center rounded-md transition-colors",
        isList ? "px-3 py-2.5" : "",
        active
          ? "bg-white shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]"
          : "hover:bg-white/70",
        pending && "opacity-60",
      )}
    >
      {editing ? (
        <input
          autoFocus
          aria-label="Session title"
          value={title}
          maxLength={120}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={rename}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              rename();
            } else if (e.key === "Escape") {
              setTitle(session.title);
              setEditing(false);
            }
          }}
          className="m-0.5 min-w-0 flex-1 rounded border border-[var(--console-line)] bg-white px-2 py-[5px] text-[13px] text-[var(--console-ink)] outline-none focus:border-[var(--console-accent)]"
        />
      ) : (
        <Link
          href={sessionHref(session.id)}
          prefetch
          title={session.title}
          aria-current={active ? "page" : undefined}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-2 text-[13px]",
            isList ? "" : "py-[7px] pl-2.5 pr-1",
            active
              ? "font-medium text-[var(--console-ink)]"
              : "text-[var(--console-muted)] group-hover:text-[var(--console-ink)]",
          )}
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate">
              {(pending ? title : session.title) || "Untitled"}
            </span>
            {isList ? (
              <span
                className="block text-[11px] font-normal text-[var(--console-faint)]"
                suppressHydrationWarning
              >
                {session.archived ? "Archived · " : ""}
                Last active {formatRelativeTime(session.last_message_at)}
              </span>
            ) : null}
          </span>
          {isList ? null : (
            <span
              className="shrink-0 text-[10px] text-[var(--console-faint)] group-hover:hidden"
              suppressHydrationWarning
            >
              {formatRelativeTime(session.last_message_at).replace(" ago", "")}
            </span>
          )}
        </Link>
      )}

      {editing ? null : (
        <div
          ref={menuRef}
          className="relative shrink-0"
          onBlur={(e) => {
            if (!menuRef.current?.contains(e.relatedTarget as Node | null)) {
              setMenuOpen(false);
            }
          }}
        >
          <button
            type="button"
            aria-label={`Session options for ${session.title}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
            className={cn(
              "flex size-6 items-center justify-center rounded text-[var(--console-faint)] hover:bg-[var(--console-panel)] hover:text-[var(--console-ink)]",
              menuOpen || isList
                ? "flex"
                : "hidden group-focus-within:flex group-hover:flex",
            )}
          >
            <MoreHorizontal className="size-3.5" aria-hidden />
          </button>
          {menuOpen ? (
            <div
              role="menu"
              className="absolute right-0 top-7 z-20 w-36 rounded-md bg-white p-1 shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  setTitle(session.title);
                  setEditing(true);
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[12px] text-[var(--console-ink)] hover:bg-[var(--console-panel)]"
              >
                <Pencil className="size-3" aria-hidden />
                Rename
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => setArchived(!session.archived)}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[12px] text-[var(--console-ink)] hover:bg-[var(--console-panel)]"
              >
                {session.archived ? (
                  <ArchiveRestore className="size-3" aria-hidden />
                ) : (
                  <Archive className="size-3" aria-hidden />
                )}
                {session.archived ? "Restore" : "Archive"}
              </button>
            </div>
          ) : null}
        </div>
      )}
      {error ? (
        <p role="alert" className="sr-only">
          {error}
        </p>
      ) : null}
    </div>
  );
}
