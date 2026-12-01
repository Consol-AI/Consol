import { SessionChatPage } from "@/components/session-chat-page";
import { QUICK_START_MAX } from "@/lib/sessions/suggestions";

/**
 * Fresh session. Nothing is stored until the first message is sent.
 * `?q=` (from Home's quick start) is sent once as the first message.
 */
export default async function NewSessionPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  const { q } = await searchParams;
  const prompt = (Array.isArray(q) ? q[0] : q)?.trim().slice(0, QUICK_START_MAX);
  return <SessionChatPage sessionId={null} initialPrompt={prompt || null} />;
}
