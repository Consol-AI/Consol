import Link from "next/link";
import { BookOpen, Plus, Search, X } from "lucide-react";
import { ImportNotes } from "@/components/knowledge/import-notes";
import { getViewer } from "@/lib/auth";
import { assertOrgAccess, ensureWorkspace } from "@/lib/factory";
import { formatRelativeTime } from "@/lib/issues/stage-meta";
import { knowledgeBaseForOrg, PINNED_TAG } from "@/lib/knowledge";
import { normalizeTags } from "@/lib/knowledge/markdown";
import { searchDocuments } from "@/lib/knowledge/search";
import { cn } from "@/lib/utils";

function knowledgeHref(params: { q?: string; tag?: string }): string {
  const search = new URLSearchParams();
  if (params.q) search.set("q", params.q);
  if (params.tag) search.set("tag", params.tag);
  const qs = search.toString();
  return qs ? `/app/knowledge?${qs}` : "/app/knowledge";
}

export default async function KnowledgePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; tag?: string }>;
}) {
  const viewer = await getViewer();
  if (!viewer) {
    return (
      <div className="m-6 rounded-xl bg-[var(--console-surface)] p-8 text-center shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)] md:m-10">
        <h1 className="text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
          Sign in required
        </h1>
      </div>
    );
  }

  const org = await ensureWorkspace(viewer);
  if (!(await assertOrgAccess(org.id, viewer.sub))) {
    return null;
  }

  const params = await searchParams;
  const q = (params.q ?? "").trim().slice(0, 200);
  const tag = normalizeTags(params.tag ?? "")[0];

  const documents = await knowledgeBaseForOrg(org.id).list();
  const hits = searchDocuments(documents, q, {
    tags: tag ? [tag] : undefined,
    limit: 100,
  });
  const allTags = [...new Set(documents.flatMap((doc) => doc.tags))].sort();

  return (
    <div className="mx-auto w-full max-w-[760px] space-y-5 px-5 py-6 md:px-8 md:py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
            Knowledge
          </h1>
          <p className="mt-1 max-w-xl text-[13px] text-[var(--console-muted)]">
            Markdown notes your agents can use. Agent stages and Forge chat
            search these notes and pull the relevant ones into their prompt.
            Tag a note <code className="rounded bg-[var(--console-panel)] px-1 text-[12px]">{PINNED_TAG}</code>{" "}
            to include it every time.
          </p>
        </div>
        <Link
          href="/app/knowledge/new"
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--console-ink)] px-2.5 text-[12px] font-medium text-white transition hover:bg-[var(--console-accent)]"
        >
          <Plus className="size-3.5" />
          New note
        </Link>
      </div>

      <section className="overflow-hidden rounded-xl bg-[var(--console-surface)] shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]">
        <form
          action="/app/knowledge"
          className="flex items-center gap-2 border-b border-[var(--console-line)] px-4 py-2"
        >
          <Search className="size-3.5 text-[var(--console-faint)]" aria-hidden />
          <input
            name="q"
            defaultValue={q}
            placeholder="Search notes"
            className="h-8 w-full bg-transparent text-[13px] outline-none placeholder:text-[var(--console-faint)]"
          />
          {tag ? <input type="hidden" name="tag" value={tag} /> : null}
        </form>

        {allTags.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--console-line)] px-4 py-2">
            {allTags.map((t) => (
              <Link
                key={t}
                href={knowledgeHref({ q, tag: t === tag ? undefined : t })}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] transition",
                  t === tag
                    ? "bg-[var(--console-ink)] text-white"
                    : "bg-[var(--console-panel)] text-[var(--console-muted)] hover:text-[var(--console-ink)]",
                )}
              >
                #{t}
                {t === tag ? <X className="size-3" aria-hidden /> : null}
              </Link>
            ))}
          </div>
        ) : null}

        {documents.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <BookOpen className="mx-auto size-7 text-[var(--console-faint)]" aria-hidden />
            <p className="mt-3 text-[13px] font-medium text-[var(--console-ink)]">
              No notes yet
            </p>
            <p className="mx-auto mt-1 max-w-sm text-[12px] text-[var(--console-muted)]">
              Write a note, or import existing markdown files below.
            </p>
          </div>
        ) : hits.length === 0 ? (
          <p className="px-4 py-6 text-center text-[12px] text-[var(--console-muted)]">
            No notes match{q ? ` “${q}”` : ""}
            {tag ? ` tagged #${tag}` : ""}.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--console-line)]">
            {hits.map(({ document, snippet }) => (
              <li key={document.id}>
                <Link
                  href={document.sourceUri ?? `/app/knowledge/${document.localId}`}
                  className="block px-4 py-3 transition hover:bg-[var(--console-hover)]"
                >
                  <h3 className="text-[14px] font-semibold tracking-tight text-[var(--console-ink)]">
                    {document.title}
                  </h3>
                  {snippet ? (
                    <p className="mt-0.5 line-clamp-2 text-[12px] text-[var(--console-muted)]">
                      {snippet}
                    </p>
                  ) : null}
                  <p className="mt-1 text-[11px] text-[var(--console-faint)]">
                    {document.tags.length
                      ? `${document.tags.map((t) => `#${t}`).join(" ")} · `
                      : ""}
                    updated {formatRelativeTime(document.updatedAt)}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl bg-[var(--console-surface)] px-4 py-3 shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]">
        <h2 className="mb-2 text-[13px] font-semibold text-[var(--console-ink)]">
          Import markdown
        </h2>
        <ImportNotes />
      </section>
    </div>
  );
}
