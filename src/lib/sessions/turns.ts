import type { ChatTurn } from "@/lib/models/types";

export const TITLE_MAX = 60;
export const UNTITLED_SESSION = "New session";

/** Cheap session title: the first non-empty line, trimmed to ~60 chars. */
export function deriveTitle(firstMessage: string, max = TITLE_MAX): string {
  const line =
    firstMessage
      .split(/\r?\n/)
      .map((l) => l.replace(/\s+/g, " ").trim())
      .find(Boolean) ?? "";
  if (!line) return UNTITLED_SESSION;
  if (line.length <= max) return line;
  const cut = line.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  // Break on a word when it doesn't throw away too much of the line.
  const base = space >= max * 0.6 ? cut.slice(0, space) : cut;
  return `${base.replace(/[\s.,;:!?-]+$/, "")}…`;
}

/**
 * Turn stored messages into model turns: drop system rows and empty content,
 * merge back-to-back turns from the same role, keep the last `limit` turns,
 * and make sure the transcript opens with a user turn.
 */
export function toChatTurns(
  messages: readonly { role: string; content: string }[],
  limit: number,
): ChatTurn[] {
  const merged: ChatTurn[] = [];
  for (const message of messages) {
    if (message.role !== "user" && message.role !== "assistant") continue;
    const content = message.content.trim();
    if (!content) continue;
    const last = merged[merged.length - 1];
    if (last && last.role === message.role) {
      last.content = `${last.content}\n\n${content}`;
    } else {
      merged.push({ role: message.role, content });
    }
  }
  let turns = limit > 0 ? merged.slice(-limit) : [];
  while (turns[0]?.role === "assistant") turns = turns.slice(1);
  return turns;
}
