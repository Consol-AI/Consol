import { getRequestViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { getTeammateBySlug } from "@/lib/teammates/registry";
import { runTeammateTurn } from "@/lib/teammates/runtime";

export const runtime = "nodejs";

type ChatBody = {
  message?: string;
  sessionId?: string | null;
  continuationToken?: string | null;
};

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const viewer = await getRequestViewer(request);
  if (!viewer) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  // Teammates are still a global file registry; require a workspace membership
  // before chat. Org-scoped teammate records land with multi-tenant storage.
  await ensureWorkspace(viewer);

  const { slug } = await context.params;
  const teammate = await getTeammateBySlug(slug);
  if (!teammate) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  const body = (await request.json()) as ChatBody;
  const message = body.message?.trim() ?? "";
  if (!message) {
    return Response.json({ error: "message required" }, { status: 400 });
  }

  const result = await runTeammateTurn({
    teammate,
    message,
    sessionId: body.sessionId,
    continuationToken: body.continuationToken,
  });

  return Response.json(result);
}
