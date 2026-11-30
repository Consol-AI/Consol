import { SessionChatPage } from "@/components/session-chat-page";

/**
 * Home: until the dashboard lands, Home is the empty "new session" composer.
 * Past sessions live in the sidebar and at /app/sessions.
 */
export default async function AppHomePage() {
  return <SessionChatPage sessionId={null} />;
}
