import { getRequestViewer } from "@/lib/auth";
import {
  confirmContextPictureProposal,
  getContextPictureProposal,
} from "@/lib/context-picture";
import { addMessage, assertOrgAccess } from "@/lib/factory";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const viewer = await getRequestViewer(request);
  if (!viewer) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const { id } = await context.params;
  const existing = await getContextPictureProposal(id);
  if (!existing) {
    return Response.json({ error: "not found" }, { status: 404 });
  }
  if (!(await assertOrgAccess(existing.organization_id, viewer.sub))) {
    return Response.json({ error: "forbidden" }, { status: 403 });
  }

  const result = await confirmContextPictureProposal({
    id,
    confirmedBy: viewer.sub,
  });
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: 400 });
  }

  let message = null;
  if (existing.session_id) {
    message = await addMessage({
      organizationId: existing.organization_id,
      sessionId: existing.session_id,
      role: "assistant",
      content:
        "Context Picture updated. The shared understanding now includes your confirmed changes.",
      authorName: "Forge AI",
    });
  }

  return Response.json({
    proposal: result.proposal,
    picture: result.picture,
    message,
  });
}
