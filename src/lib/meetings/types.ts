/** One discussion topic the AI wants to cover in the meeting. */
export type MeetingTopic = {
  id: string;
  title: string;
  detail?: string;
  /** Optional notes captured during the meeting. */
  notes?: string;
  /** Marked covered while discussing. */
  covered?: boolean;
};

/** A suggested time window for the meeting. */
export type MeetingSlot = {
  id: string;
  /** ISO start time. */
  start: string;
  /** ISO end time. */
  end: string;
  /** Optional human label, e.g. "Tomorrow morning". */
  label?: string;
};

export type MeetingStatus =
  | "proposed"
  | "confirmed"
  | "active"
  | "completed"
  | "cancelled";

export type Meeting = {
  id: string;
  organization_id: string;
  work_item_id: string;
  process_id: string;
  title: string;
  reason: string;
  topics: MeetingTopic[];
  suggested_slots: MeetingSlot[];
  scheduled_at: string | null;
  duration_minutes: number;
  status: MeetingStatus;
  outcome: string | null;
  feedback: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
};

/** Structured block the prepare agent embeds for parsing. */
export type MeetingProposalDraft = {
  title: string;
  reason?: string;
  durationMinutes?: number;
  topics: Array<{ title: string; detail?: string }>;
  suggestedSlots?: Array<{ start: string; end: string; label?: string }>;
};
