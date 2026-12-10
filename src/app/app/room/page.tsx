import { WorkspaceRoomPage } from "@/components/workspace-room-page";
import { QUICK_START_MAX } from "@/lib/sessions/suggestions";

export default async function RoomPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  const prompt = typeof q === "string" ? q.slice(0, QUICK_START_MAX) : null;
  return <WorkspaceRoomPage initialPrompt={prompt} />;
}
