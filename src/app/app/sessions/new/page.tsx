import { SessionChatPage } from "@/components/session-chat-page";

/** Fresh session. Nothing is stored until the first message is sent. */
export default async function NewSessionPage() {
  return <SessionChatPage sessionId={null} />;
}
