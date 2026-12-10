import { getRequestViewer } from "@/lib/auth";
import {
  dismissContextPictureProposal,
  getContextPictureProposal,
} from "@/lib/context-picture";
import { assertOrgAccess } from "@/lib/factory";

export const runtime = "nodejs";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const viewer = await getRequestViewer(_request);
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
  const proposal = await dismissContextPictureProposal({ id });
  return Response.json({ proposal });
}