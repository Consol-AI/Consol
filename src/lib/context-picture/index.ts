import { sql } from "@/lib/db";
import {
  applyPicturePatch,
  cleanPicturePatch,
  formatContextPictureForPrompt,
  parsePictureContent,
} from "@/lib/context-picture/content";
import {
  emptyPictureContent,
  patchHasChanges,
  type ContextPictureContent,
  type ContextPicturePatch,
  type ContextPictureProposalState,
  type ContextPictureProposalView,
  type ContextPictureView,
} from "@/lib/context-picture/types";
import { createId } from "@/lib/id";

export {
  applyPicturePatch,
  cleanPicturePatch,
  formatContextPictureForPrompt,
  parsePictureContent,
} from "@/lib/context-picture/content";
export {
  emptyPictureContent,
  isPictureEmpty,
  patchHasChanges,
} from "@/lib/context-picture/types";
export type {
  ContextPictureContent,
  ContextPicturePatch,
  ContextPictureProposalState,
  ContextPictureProposalView,
  ContextPictureView,
} from "@/lib/context-picture/types";

type PictureRow = {
  organization_id: string;
  content: unknown;
  revision: number;
  updated_by: string | null;
  updated_at: string | Date;
};

type ProposalRow = {
  id: string;
  organization_id: string;
  session_id: string | null;
  message_id: string | null;
  source_message_id: string | null;
  patch: unknown;
  base_revision: number;
  state: string;
  created_by: string;
  confirmed_by: string | null;
  created_at: string | Date;
  updated_at: string | Date;
};

function iso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function toPicture(row: PictureRow): ContextPictureView {
  return {
    organization_id: row.organization_id,
    content: parsePictureContent(row.content),
    revision: row.revision,
    updated_by: row.updated_by,
    updated_at: iso(row.updated_at),
  };
}

function toProposal(row: ProposalRow): ContextPictureProposalView {
  return {
    id: row.id,
    message_id: row.message_id,
    patch: cleanPicturePatch(row.patch) ?? {},
    base_revision: row.base_revision,
    state: row.state as ContextPictureProposalState,
    created_at: iso(row.created_at),
  };
}

/** Ensure a picture row exists; returns the current picture. */
export async function getOrCreateContextPicture(
  organizationId: string,
): Promise<ContextPictureView> {
  const existing = await sql<PictureRow>(
    `select * from context_pictures where organization_id = $1`,
    [organizationId],
  );
  if (existing[0]) return toPicture(existing[0]);
  await sql(
    `insert into context_pictures (organization_id, content)
     values ($1, $2::jsonb)
     on conflict (organization_id) do nothing`,
    [organizationId, JSON.stringify(emptyPictureContent())],
  );
  const rows = await sql<PictureRow>(
    `select * from context_pictures where organization_id = $1`,
    [organizationId],
  );
  return toPicture(rows[0]!);
}

export async function getContextPicture(
  organizationId: string,
): Promise<ContextPictureView | null> {
  const rows = await sql<PictureRow>(
    `select * from context_pictures where organization_id = $1`,
    [organizationId],
  );
  return rows[0] ? toPicture(rows[0]) : null;
}

/** Prompt snippet for Forge / agents, or null when empty. */
export async function contextPicturePromptFor(
  organizationId: string | null | undefined,
): Promise<string | null> {
  if (!organizationId) return null;
  const picture = await getOrCreateContextPicture(organizationId);
  return formatContextPictureForPrompt(picture.content);
}

export async function createContextPictureProposal(input: {
  organizationId: string;
  sessionId: string;
  messageId: string;
  sourceMessageId: string;
  patch: ContextPicturePatch;
  createdBy: string;
}): Promise<ContextPictureProposalView> {
  const picture = await getOrCreateContextPicture(input.organizationId);
  const id = createId("cpp");
  // One open picture proposal per session — supersede older ones.
  await sql(
    `update context_picture_proposals
     set state = 'superseded', updated_at = now()
     where session_id = $1 and state = 'proposed'`,
    [input.sessionId],
  );
  await sql(
    `insert into context_picture_proposals (
       id, organization_id, session_id, message_id, source_message_id,
       patch, base_revision, created_by
     ) values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)`,
    [
      id,
      input.organizationId,
      input.sessionId,
      input.messageId,
      input.sourceMessageId,
      JSON.stringify(input.patch),
      picture.revision,
      input.createdBy,
    ],
  );
  const rows = await sql<ProposalRow>(
    `select * from context_picture_proposals where id = $1`,
    [id],
  );
  return toProposal(rows[0]!);
}

export async function listContextPictureProposals(
  organizationId: string,
  opts: { sessionId?: string } = {},
): Promise<ContextPictureProposalView[]> {
  const rows = opts.sessionId
    ? await sql<ProposalRow>(
        `select * from context_picture_proposals
         where organization_id = $1 and session_id = $2
         order by created_at asc`,
        [organizationId, opts.sessionId],
      )
    : await sql<ProposalRow>(
        `select * from context_picture_proposals
         where organization_id = $1
         order by created_at desc
         limit 50`,
        [organizationId],
      );
  return rows.map(toProposal);
}

export async function getContextPictureProposal(
  id: string,
): Promise<
  | (ContextPictureProposalView & {
      organization_id: string;
      session_id: string | null;
    })
  | null
> {
  const rows = await sql<ProposalRow>(
    `select * from context_picture_proposals where id = $1`,
    [id],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    ...toProposal(row),
    organization_id: row.organization_id,
    session_id: row.session_id,
  };
}

export async function confirmContextPictureProposal(input: {
  id: string;
  confirmedBy: string;
}): Promise<
  | { ok: true; picture: ContextPictureView; proposal: ContextPictureProposalView }
  | { ok: false; error: string }
> {
  const rows = await sql<ProposalRow>(
    `select * from context_picture_proposals where id = $1`,
    [input.id],
  );
  const row = rows[0];
  if (!row) return { ok: false, error: "proposal not found" };
  if (row.state !== "proposed") {
    return { ok: false, error: `proposal is ${row.state}` };
  }
  const patch = cleanPicturePatch(row.patch);
  if (!patch || !patchHasChanges(patch)) {
    return { ok: false, error: "empty patch" };
  }

  const picture = await getOrCreateContextPicture(row.organization_id);
  const nextContent = applyPicturePatch(picture.content, patch);
  await sql(
    `update context_pictures
     set content = $2::jsonb,
         revision = revision + 1,
         updated_by = $3,
         updated_at = now()
     where organization_id = $1`,
    [row.organization_id, JSON.stringify(nextContent), input.confirmedBy],
  );
  await sql(
    `update context_picture_proposals
     set state = 'confirmed', confirmed_by = $2, updated_at = now()
     where id = $1`,
    [input.id, input.confirmedBy],
  );

  const updated = await getOrCreateContextPicture(row.organization_id);
  const proposalRows = await sql<ProposalRow>(
    `select * from context_picture_proposals where id = $1`,
    [input.id],
  );
  return {
    ok: true,
    picture: updated,
    proposal: toProposal(proposalRows[0]!),
  };
}

export async function dismissContextPictureProposal(input: {
  id: string;
}): Promise<ContextPictureProposalView | null> {
  await sql(
    `update context_picture_proposals
     set state = 'dismissed', updated_at = now()
     where id = $1 and state = 'proposed'`,
    [input.id],
  );
  const rows = await sql<ProposalRow>(
    `select * from context_picture_proposals where id = $1`,
    [input.id],
  );
  return rows[0] ? toProposal(rows[0]) : null;
}

/** Replace the whole picture (manual edit from the rail). */
export async function replaceContextPicture(input: {
  organizationId: string;
  content: ContextPictureContent;
  updatedBy: string;
}): Promise<ContextPictureView> {
  await getOrCreateContextPicture(input.organizationId);
  const content = parsePictureContent(input.content);
  await sql(
    `update context_pictures
     set content = $2::jsonb,
         revision = revision + 1,
         updated_by = $3,
         updated_at = now()
     where organization_id = $1`,
    [input.organizationId, JSON.stringify(content), input.updatedBy],
  );
  return (await getOrCreateContextPicture(input.organizationId))!;
}
