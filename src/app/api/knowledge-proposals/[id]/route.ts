import { getRequestViewer } from "@/lib/auth";
import { getKnowledgeProposalForViewer } from "@/lib/knowledge-proposals";

export const runtime = "nodejs";

/** Current state of a knowledge base proposal. */
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const viewer = await getRequestViewer(request);
  if (!viewer) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await context.params;
  const result = await getKnowledgeProposalForViewer(id, viewer.sub);
  if (!result.ok) {
    return Response.json({ error: result.error }, { status: result.status });
  }
  return Response.json({ proposal: result.proposal });
}
