import { revalidatePath } from "next/cache";
import { getRequestViewer } from "@/lib/auth";
import { confirmKnowledgeProposal } from "@/lib/knowledge-proposals";

export const runtime = "nodejs";

type ConfirmBody = {
  action?: unknown;
  title?: unknown;
  body?: unknown;
  tags?: unknown;
  workItemIds?: unknown;
  baseUpdatedAt?: unknown;
};

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

/**
 * Write the proposed entry with the user's final (possibly edited) draft.
 * Idempotent on the proposal id: retries return the entry already written.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const viewer = await getRequestViewer(request);
  if (!viewer) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await context.params;

  const body = (await request.json().catch(() => ({}))) as ConfirmBody;
  const result = await confirmKnowledgeProposal({
    id,
    viewerSub: viewer.sub,
    action: body.action === "update" ? "update" : "create",
    title: typeof body.title === "string" ? body.title : "",
    body: typeof body.body === "string" ? body.body : "",
    tags: strings(body.tags),
    workItemIds: strings(body.workItemIds),
    baseUpdatedAt:
      typeof body.baseUpdatedAt === "string" ? body.baseUpdatedAt : null,
  });
  if (!result.ok) {
    return Response.json(
      {
        error: result.error,
        proposal: result.proposal ?? null,
        latest: result.latest ?? null,
      },
      { status: result.status },
    );
  }

  if (result.proposal.note) {
    revalidatePath("/app/knowledge");
    revalidatePath(result.proposal.note.href);
  }
  return Response.json({
    proposal: result.proposal,
    message: result.message ?? null,
  });
}
