import { sql } from "@/lib/db";
import { createId } from "@/lib/id";
import {
  materializeSlots,
  materializeTopics,
  parseMeetingProposalDraft,
  topicsFromMarkdown,
} from "@/lib/meetings/parse";
import type {
  Meeting,
  MeetingProposalDraft,
  MeetingSlot,
  MeetingStatus,
  MeetingTopic,
} from "@/lib/meetings/types";

function iso(value: unknown): string {
  return value instanceof Date ? value.toISOString() : String(value ?? "");
}

function parseTopics(raw: unknown): MeetingTopic[] {
  if (typeof raw === "string") {
    try {
      return parseTopics(JSON.parse(raw));
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (entry): entry is MeetingTopic =>
      !!entry &&
      typeof entry === "object" &&
      typeof (entry as MeetingTopic).id === "string" &&
      typeof (entry as MeetingTopic).title === "string",
  );
}

function parseSlots(raw: unknown): MeetingSlot[] {
  if (typeof raw === "string") {
    try {
      return parseSlots(JSON.parse(raw));
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (entry): entry is MeetingSlot =>
      !!entry &&
      typeof entry === "object" &&
      typeof (entry as MeetingSlot).id === "string" &&
      typeof (entry as MeetingSlot).start === "string" &&
      typeof (entry as MeetingSlot).end === "string",
  );
}

function mapRow(row: Record<string, unknown>): Meeting {
  return {
    id: String(row.id),
    organization_id: String(row.organization_id),
    work_item_id: String(row.work_item_id),
    process_id: String(row.process_id),
    title: String(row.title),
    reason: String(row.reason ?? ""),
    topics: parseTopics(row.topics),
    suggested_slots: parseSlots(row.suggested_slots),
    scheduled_at: row.scheduled_at ? iso(row.scheduled_at) : null,
    duration_minutes: Number(row.duration_minutes) || 30,
    status: String(row.status) as MeetingStatus,
    outcome: row.outcome == null ? null : String(row.outcome),
    feedback: row.feedback == null ? null : String(row.feedback),
    created_by: String(row.created_by),
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  };
}

export async function getMeeting(id: string): Promise<Meeting | null> {
  const rows = await sql(`select * from meetings where id = $1`, [id]);
  return rows[0] ? mapRow(rows[0]) : null;
}

/** Latest open (not completed/cancelled) meeting for a work item. */
export async function getOpenMeetingForWorkItem(
  workItemId: string,
): Promise<Meeting | null> {
  const rows = await sql(
    `select * from meetings
     where work_item_id = $1
       and status in ('proposed', 'confirmed', 'active')
     order by created_at desc
     limit 1`,
    [workItemId],
  );
  return rows[0] ? mapRow(rows[0]) : null;
}

export async function listOpenMeetingsForOrg(
  organizationId: string,
  limit = 12,
): Promise<Meeting[]> {
  const rows = await sql(
    `select * from meetings
     where organization_id = $1
       and status in ('proposed', 'confirmed', 'active')
     order by
       case status
         when 'active' then 0
         when 'confirmed' then 1
         else 2
       end,
       coalesce(scheduled_at, created_at) asc
     limit $2`,
    [organizationId, limit],
  );
  return rows.map(mapRow);
}

export async function createMeeting(input: {
  organizationId: string;
  workItemId: string;
  processId: string;
  createdBy: string;
  draft: MeetingProposalDraft;
  /** Defaults to proposed. Use active when the human starts a meeting now. */
  status?: MeetingStatus;
}): Promise<Meeting> {
  const duration = input.draft.durationMinutes ?? 30;
  const id = createId("mtg");
  const topics = materializeTopics(input.draft.topics);
  const slots = materializeSlots(input.draft.suggestedSlots, duration);
  const status: MeetingStatus = input.status ?? "proposed";
  const rows = await sql(
    `insert into meetings (
       id, organization_id, work_item_id, process_id,
       title, reason, topics, suggested_slots, duration_minutes,
       status, scheduled_at, created_by
     ) values (
       $1, $2, $3, $4,
       $5, $6, $7::jsonb, $8::jsonb, $9,
       $10, $11, $12
     )
     returning *`,
    [
      id,
      input.organizationId,
      input.workItemId,
      input.processId,
      input.draft.title.trim(),
      (input.draft.reason ?? "").trim(),
      JSON.stringify(topics),
      JSON.stringify(slots),
      duration,
      status,
      status === "active" ? new Date().toISOString() : null,
      input.createdBy,
    ],
  );
  return mapRow(rows[0]!);
}

/**
 * Ensure the work item has an open meeting. Parses the latest agent briefing
 * when present; otherwise builds a minimal proposal from the work title.
 */
export async function ensureMeetingForWorkItem(input: {
  organizationId: string;
  workItemId: string;
  processId: string;
  createdBy: string;
  workItemTitle: string;
  agentContent?: string | null;
}): Promise<Meeting> {
  const existing = await getOpenMeetingForWorkItem(input.workItemId);
  if (existing) return existing;

  const fromAgent = input.agentContent
    ? parseMeetingProposalDraft(input.agentContent)
    : null;
  if (fromAgent) {
    return createMeeting({
      organizationId: input.organizationId,
      workItemId: input.workItemId,
      processId: input.processId,
      createdBy: input.createdBy,
      draft: fromAgent,
    });
  }

  const markdownTopics = input.agentContent
    ? topicsFromMarkdown(input.agentContent)
    : [];
  const topics =
    markdownTopics.length > 0
      ? markdownTopics.map((t) =>
          t.detail ? { title: t.title, detail: t.detail } : { title: t.title },
        )
      : [
          {
            title: "Review progress",
            detail: "Walk through what changed and what still needs a decision.",
          },
          {
            title: "Decide go-ahead vs keep working",
            detail: "Confirm whether the AI should continue or stop this loop.",
          },
        ];

  return createMeeting({
    organizationId: input.organizationId,
    workItemId: input.workItemId,
    processId: input.processId,
    createdBy: input.createdBy,
    draft: {
      title: `Check-in: ${input.workItemTitle}`.slice(0, 120),
      reason: "AI requested a meeting to discuss open topics before continuing.",
      durationMinutes: 25,
      topics,
    },
  });
}

export async function confirmMeetingSlot(input: {
  meetingId: string;
  slotStart: string;
  actorSub: string;
}): Promise<Meeting> {
  const meeting = await getMeeting(input.meetingId);
  if (!meeting) throw new Error("Meeting not found");
  if (meeting.status !== "proposed" && meeting.status !== "confirmed") {
    throw new Error("Meeting can no longer be rescheduled");
  }
  const start = new Date(input.slotStart);
  if (Number.isNaN(start.getTime())) throw new Error("Invalid meeting time");

  const rows = await sql(
    `update meetings
     set scheduled_at = $2,
         status = 'confirmed',
         updated_at = now()
     where id = $1
     returning *`,
    [input.meetingId, start.toISOString()],
  );
  return mapRow(rows[0]!);
}

export async function startMeetingNow(input: {
  meetingId: string;
  actorSub: string;
}): Promise<Meeting> {
  const meeting = await getMeeting(input.meetingId);
  if (!meeting) throw new Error("Meeting not found");
  if (
    meeting.status !== "proposed" &&
    meeting.status !== "confirmed" &&
    meeting.status !== "active"
  ) {
    throw new Error("Meeting is not open");
  }
  const rows = await sql(
    `update meetings
     set status = 'active',
         scheduled_at = coalesce(scheduled_at, now()),
         updated_at = now()
     where id = $1
     returning *`,
    [input.meetingId],
  );
  return mapRow(rows[0]!);
}

export async function updateMeetingTopics(input: {
  meetingId: string;
  topics: MeetingTopic[];
}): Promise<Meeting> {
  const rows = await sql(
    `update meetings
     set topics = $2::jsonb,
         updated_at = now()
     where id = $1
     returning *`,
    [input.meetingId, JSON.stringify(input.topics)],
  );
  if (!rows[0]) throw new Error("Meeting not found");
  return mapRow(rows[0]);
}

export async function completeMeeting(input: {
  meetingId: string;
  outcome: "approve" | "reject";
  feedback?: string;
}): Promise<Meeting> {
  const rows = await sql(
    `update meetings
     set status = 'completed',
         outcome = $2,
         feedback = $3,
         updated_at = now()
     where id = $1
     returning *`,
    [input.meetingId, input.outcome, input.feedback?.trim() || null],
  );
  if (!rows[0]) throw new Error("Meeting not found");
  return mapRow(rows[0]);
}
