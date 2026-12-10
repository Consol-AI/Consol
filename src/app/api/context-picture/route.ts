import { getRequestViewer } from "@/lib/auth";
import {
  getOrCreateContextPicture,
  parsePictureContent,
  replaceContextPicture,
} from "@/lib/context-picture";
import { assertOrgAccess } from "@/lib/factory";

export const runtime = "nodejs";

/** Read the org Context Picture (creates an empty one if missing). */
export async function GET(request: Request) {
  const viewer = await getRequestViewer(request);
  if (!viewer) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const organizationId = new URL(request.url).searchParams.get(
    "organizationId",
  );
  if (!organizationId) {
    return Response.json({ error: "organizationId required" }, { status: 400 });
  }
  if (!(await assertOrgAccess(organizationId, viewer.sub))) {
    return Response.json({ error: "forbidden" }, { status: 403 });
  }
  const picture = await getOrCreateContextPicture(organizationId);
  return Response.json({ picture });
}

/** Manual edit from the Context Picture rail. */
export async function PUT(request: Request) {
  const viewer = await getRequestViewer(request);
  if (!viewer) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  const body = (await request.json()) as {
    organizationId?: string;
    content?: unknown;
  };
  const organizationId = body.organizationId?.trim();
  if (!organizationId) {
    return Response.json({ error: "organizationId required" }, { status: 400 });
  }
  if (!(await assertOrgAccess(organizationId, viewer.sub))) {
    return Response.json({ error: "forbidden" }, { status: 403 });
  }
  const picture = await replaceContextPicture({
    organizationId,
    content: parsePictureContent(body.content),
    updatedBy: viewer.sub,
  });
  return Response.json({ picture });
}
