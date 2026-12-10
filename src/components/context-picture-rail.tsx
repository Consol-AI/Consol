"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  CircleHelp,
  Flag,
  ListChecks,
  Scale,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  isPictureEmpty,
  type ContextPictureContent,
  type ContextPictureView,
} from "@/lib/context-picture/types";
import { cn } from "@/lib/utils";
import { formatRelativeTime } from "@/lib/issues/stage-meta";

function Section({
  icon: Icon,
  title,
  children,
  empty,
}: {
  icon: typeof Flag;
  title: string;
  children: React.ReactNode;
  empty?: boolean;
}) {
  return (
    <section className="space-y-1.5">
      <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--console-faint)]">
        <Icon className="size-3 opacity-70" aria-hidden />
        {title}
      </h3>
      {empty ? (
        <p className="text-[12px] text-[var(--console-faint)]">None yet</p>
      ) : (
        children
      )}
    </section>
  );
}

function BulletList({ items }: { items: string[] }) {
  return (
    <ul className="space-y-1">
      {items.map((item) => (
        <li
          key={item}
          className="text-[12.5px] leading-snug text-[var(--console-ink)]"
        >
          {item}
        </li>
      ))}
    </ul>
  );
}

/**
 * Living Context Picture beside the Workspace Room. Forge proposes patches
 * in chat; the rail shows what the team currently agrees on.
 */
export function ContextPictureRail({
  organizationId,
  picture,
  className,
}: {
  organizationId: string;
  picture: ContextPictureView;
  className?: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(picture.content);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const empty = isPictureEmpty(picture.content);

  function startEdit() {
    setDraft(picture.content);
    setError(null);
    setEditing(true);
  }

  function save() {
    startTransition(async () => {
      setError(null);
      const res = await fetch("/api/context-picture", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          organizationId,
          content: draft,
        }),
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        setError(detail || "Could not save");
        return;
      }
      setEditing(false);
      router.refresh();
    });
  }

  return (
    <aside
      className={cn(
        "flex min-h-0 w-full flex-col border-[var(--console-line)] bg-[var(--console-surface)]/40 lg:w-[300px] lg:shrink-0 lg:border-l",
        className,
      )}
      data-testid="context-picture-rail"
    >
      <div className="flex items-start justify-between gap-2 border-b border-[var(--console-line)] px-4 py-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--console-ink)]">
            <Sparkles className="size-3.5 text-primary" aria-hidden />
            Context Picture
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--console-muted)]">
            Shared understanding · rev {picture.revision}
            {picture.updated_at
              ? ` · ${formatRelativeTime(picture.updated_at)}`
              : ""}
          </p>
        </div>
        {!editing ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 shrink-0 px-2 text-[11px]"
            onClick={startEdit}
          >
            Edit
          </Button>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-auto px-4 py-3">
        {editing ? (
          <PictureEditor
            value={draft}
            onChange={setDraft}
            error={error}
            pending={pending}
            onCancel={() => setEditing(false)}
            onSave={save}
          />
        ) : empty ? (
          <p className="text-[12.5px] leading-relaxed text-[var(--console-muted)]">
            Discuss goals and decisions in the Room. Forge will propose updates
            here as understanding settles — confirm them to keep the shared
            picture sharp.
          </p>
        ) : (
          <>
            <Section
              icon={Flag}
              title="Goals"
              empty={picture.content.goals.length === 0}
            >
              <BulletList items={picture.content.goals} />
            </Section>
            <Section
              icon={Scale}
              title="Decisions"
              empty={picture.content.decisions.length === 0}
            >
              <BulletList
                items={picture.content.decisions.map((d) => d.text)}
              />
            </Section>
            <Section
              icon={ListChecks}
              title="Requirements"
              empty={picture.content.requirements.length === 0}
            >
              <BulletList items={picture.content.requirements} />
            </Section>
            <Section
              icon={CircleHelp}
              title="Open questions"
              empty={picture.content.openQuestions.length === 0}
            >
              <BulletList items={picture.content.openQuestions} />
            </Section>
            {picture.content.notes.trim() ? (
              <Section icon={Sparkles} title="Notes">
                <p className="whitespace-pre-wrap text-[12.5px] leading-snug text-[var(--console-ink)]">
                  {picture.content.notes}
                </p>
              </Section>
            ) : null}
          </>
        )}
      </div>
    </aside>
  );
}

function PictureEditor({
  value,
  onChange,
  error,
  pending,
  onCancel,
  onSave,
}: {
  value: ContextPictureContent;
  onChange: (next: ContextPictureContent) => void;
  error: string | null;
  pending: boolean;
  onCancel: () => void;
  onSave: () => void;
}) {
  function linesField(
    label: string,
    key: "goals" | "requirements" | "openQuestions",
  ) {
    return (
      <label className="block space-y-1">
        <span className="text-[11px] font-medium text-[var(--console-faint)]">
          {label} (one per line)
        </span>
        <textarea
          className="min-h-[72px] w-full rounded-md border border-[var(--console-line)] bg-background px-2 py-1.5 text-[12px] text-[var(--console-ink)] outline-none focus-visible:border-ring"
          value={value[key].join("\n")}
          onChange={(e) =>
            onChange({
              ...value,
              [key]: e.target.value
                .split("\n")
                .map((s) => s.trim())
                .filter(Boolean),
            })
          }
        />
      </label>
    );
  }

  return (
    <div className="space-y-3">
      {linesField("Goals", "goals")}
      <label className="block space-y-1">
        <span className="text-[11px] font-medium text-[var(--console-faint)]">
          Decisions (one per line)
        </span>
        <textarea
          className="min-h-[72px] w-full rounded-md border border-[var(--console-line)] bg-background px-2 py-1.5 text-[12px] text-[var(--console-ink)] outline-none focus-visible:border-ring"
          value={value.decisions.map((d) => d.text).join("\n")}
          onChange={(e) =>
            onChange({
              ...value,
              decisions: e.target.value
                .split("\n")
                .map((s) => s.trim())
                .filter(Boolean)
                .map((text) => ({ text })),
            })
          }
        />
      </label>
      {linesField("Requirements", "requirements")}
      {linesField("Open questions", "openQuestions")}
      <label className="block space-y-1">
        <span className="text-[11px] font-medium text-[var(--console-faint)]">
          Notes
        </span>
        <textarea
          className="min-h-[64px] w-full rounded-md border border-[var(--console-line)] bg-background px-2 py-1.5 text-[12px] text-[var(--console-ink)] outline-none focus-visible:border-ring"
          value={value.notes}
          onChange={(e) => onChange({ ...value, notes: e.target.value })}
        />
      </label>
      {error ? (
        <p className="text-[11px] text-destructive">{error.slice(0, 200)}</p>
      ) : null}
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          disabled={pending}
          onClick={onSave}
          className="h-7"
        >
          Save
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={pending}
          onClick={onCancel}
          className="h-7"
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}
