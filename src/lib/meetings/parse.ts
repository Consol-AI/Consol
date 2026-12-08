import { createId } from "@/lib/id";
import type {
  MeetingProposalDraft,
  MeetingSlot,
  MeetingTopic,
} from "@/lib/meetings/types";

const FENCE_RE =
  /```(?:meeting-proposal|json)\s*\n([\s\S]*?)```/gi;

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asTopics(raw: unknown): MeetingProposalDraft["topics"] {
  if (!Array.isArray(raw)) return [];
  const topics: MeetingProposalDraft["topics"] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const row = entry as Record<string, unknown>;
    const title = asString(row.title) || asString(row.name);
    if (!title) continue;
    const detail = asString(row.detail) || asString(row.description) || undefined;
    topics.push(detail ? { title, detail } : { title });
  }
  return topics;
}

function asSlots(raw: unknown): MeetingProposalDraft["suggestedSlots"] {
  if (!Array.isArray(raw)) return [];
  const slots: NonNullable<MeetingProposalDraft["suggestedSlots"]> = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const row = entry as Record<string, unknown>;
    const start = asString(row.start);
    const end = asString(row.end);
    if (!start || !end || Number.isNaN(Date.parse(start)) || Number.isNaN(Date.parse(end))) {
      continue;
    }
    const label = asString(row.label) || undefined;
    slots.push(label ? { start, end, label } : { start, end });
  }
  return slots;
}

/** Parse a meeting-proposal fence (or bare JSON object) from agent markdown. */
export function parseMeetingProposalDraft(
  content: string,
): MeetingProposalDraft | null {
  const text = content.trim();
  if (!text) return null;

  const candidates: string[] = [];
  for (const match of text.matchAll(FENCE_RE)) {
    if (match[1]?.trim()) candidates.push(match[1].trim());
  }
  // Whole-body JSON fallback.
  if (text.startsWith("{")) candidates.push(text);

  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
      const root = parsed as Record<string, unknown>;
      const body =
        root.meeting && typeof root.meeting === "object" && !Array.isArray(root.meeting)
          ? (root.meeting as Record<string, unknown>)
          : root;
      const title = asString(body.title);
      const topics = asTopics(body.topics);
      if (!title || topics.length === 0) continue;
      const reason = asString(body.reason) || undefined;
      const durationRaw = body.durationMinutes ?? body.duration_minutes;
      const durationMinutes =
        typeof durationRaw === "number" && Number.isFinite(durationRaw)
          ? Math.max(5, Math.min(180, Math.round(durationRaw)))
          : undefined;
      const suggestedSlots = asSlots(body.suggestedSlots ?? body.suggested_slots);
      return {
        title,
        ...(reason ? { reason } : {}),
        ...(durationMinutes ? { durationMinutes } : {}),
        topics,
        ...(suggestedSlots?.length ? { suggestedSlots } : {}),
      };
    } catch {
      // try next candidate
    }
  }

  return null;
}

/** Fallback topics from markdown bullets under Agenda / Topics headings. */
export function topicsFromMarkdown(content: string): MeetingTopic[] {
  const lines = content.split("\n");
  const topics: MeetingTopic[] = [];
  let inSection = false;
  for (const line of lines) {
    if (/^#{1,3}\s+(agenda|topics|discussion)\b/i.test(line.trim())) {
      inSection = true;
      continue;
    }
    if (inSection && /^#{1,3}\s+/.test(line.trim())) break;
    if (!inSection) continue;
    const bullet = line.match(/^\s*[-*]\s+(.+)$/);
    if (!bullet?.[1]) continue;
    const title = bullet[1].replace(/\*\*/g, "").trim();
    if (!title) continue;
    topics.push({ id: createId("mtp"), title });
    if (topics.length >= 8) break;
  }
  return topics;
}

/** Next few workday slots when the agent didn't suggest concrete times. */
export function defaultSuggestedSlots(
  durationMinutes = 30,
  count = 3,
  now = new Date(),
): MeetingSlot[] {
  const slots: MeetingSlot[] = [];
  const cursor = new Date(now);
  cursor.setMinutes(0, 0, 0);
  // Start looking from the next whole hour.
  cursor.setHours(cursor.getHours() + 1);

  while (slots.length < count) {
    const day = cursor.getDay(); // 0 Sun … 6 Sat
    const hour = cursor.getHours();
    if (day !== 0 && day !== 6 && hour >= 9 && hour <= 16) {
      const start = new Date(cursor);
      const end = new Date(start.getTime() + durationMinutes * 60_000);
      const sameDay = start.toDateString() === now.toDateString();
      const label = sameDay
        ? `Today ${formatClock(start)}`
        : `${weekday(start)} ${formatClock(start)}`;
      slots.push({
        id: createId("msl"),
        start: start.toISOString(),
        end: end.toISOString(),
        label,
      });
      cursor.setHours(cursor.getHours() + 2);
      continue;
    }
    if (hour > 16) {
      cursor.setDate(cursor.getDate() + 1);
      cursor.setHours(9, 0, 0, 0);
    } else if (day === 0 || day === 6) {
      cursor.setDate(cursor.getDate() + (day === 6 ? 2 : 1));
      cursor.setHours(9, 0, 0, 0);
    } else {
      cursor.setHours(cursor.getHours() + 1);
    }
  }
  return slots;
}

function formatClock(date: Date): string {
  return date.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

function weekday(date: Date): string {
  return date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
}

export function materializeTopics(
  draft: MeetingProposalDraft["topics"],
): MeetingTopic[] {
  return draft.map((topic) => ({
    id: createId("mtp"),
    title: topic.title,
    ...(topic.detail ? { detail: topic.detail } : {}),
  }));
}

export function materializeSlots(
  draft: MeetingProposalDraft["suggestedSlots"] | undefined,
  durationMinutes: number,
): MeetingSlot[] {
  if (draft?.length) {
    return draft.map((slot) => ({
      id: createId("msl"),
      start: slot.start,
      end: slot.end,
      ...(slot.label ? { label: slot.label } : {}),
    }));
  }
  return defaultSuggestedSlots(durationMinutes);
}
