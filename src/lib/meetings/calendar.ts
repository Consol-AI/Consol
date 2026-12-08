import type { Meeting, MeetingTopic } from "@/lib/meetings/types";

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Compact UTC stamp for Google Calendar / ICS (YYYYMMDDTHHMMSSZ). */
export function toCalendarStamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

function topicsBlock(topics: MeetingTopic[]): string {
  return topics
    .map((topic, i) => `${i + 1}. ${topic.title}${topic.detail ? ` — ${topic.detail}` : ""}`)
    .join("\n");
}

/**
 * Google Calendar "create event" deep link (no OAuth). Opens the compose
 * form with title, times, and topic details filled in.
 */
export function googleCalendarUrl(meeting: Pick<
  Meeting,
  "title" | "reason" | "topics" | "scheduled_at" | "duration_minutes"
>): string | null {
  if (!meeting.scheduled_at) return null;
  const start = new Date(meeting.scheduled_at);
  if (Number.isNaN(start.getTime())) return null;
  const end = new Date(start.getTime() + meeting.duration_minutes * 60_000);
  const startStamp = toCalendarStamp(start.toISOString());
  const endStamp = toCalendarStamp(end.toISOString());
  if (!startStamp || !endStamp) return null;

  const details = [
    meeting.reason.trim(),
    "",
    "Topics:",
    topicsBlock(meeting.topics),
    "",
    "From Consol AI meeting",
  ]
    .filter((line, i, arr) => !(line === "" && arr[i - 1] === ""))
    .join("\n")
    .trim();

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: meeting.title,
    dates: `${startStamp}/${endStamp}`,
    details,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/** Minimal ICS for download / Apple Calendar / Outlook. */
export function meetingIcs(meeting: Meeting): string | null {
  if (!meeting.scheduled_at) return null;
  const start = new Date(meeting.scheduled_at);
  if (Number.isNaN(start.getTime())) return null;
  const end = new Date(start.getTime() + meeting.duration_minutes * 60_000);
  const startStamp = toCalendarStamp(start.toISOString());
  const endStamp = toCalendarStamp(end.toISOString());
  if (!startStamp || !endStamp) return null;

  const description = [
    meeting.reason.trim(),
    "",
    "Topics:",
    topicsBlock(meeting.topics),
  ]
    .join("\\n")
    .replace(/\n/g, "\\n");

  const stamp = toCalendarStamp(new Date().toISOString());
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Consol//AI Meeting//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${meeting.id}@consol`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${startStamp}`,
    `DTEND:${endStamp}`,
    `SUMMARY:${escapeIcs(meeting.title)}`,
    `DESCRIPTION:${escapeIcs(description)}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

function escapeIcs(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}
