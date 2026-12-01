import {
  bearerToken,
  idempotencyExternalId,
  inputsFromBody,
  triggerTokenMatches,
} from "@/lib/flows/trigger-kinds";
import { fireTrigger, getTriggerForRequest } from "@/lib/flows/triggers";
import { workItemHref } from "@/lib/work-links";

export const runtime = "nodejs";

const MAX_BODY_BYTES = 1024 * 1024;

function unauthorized() {
  // Unknown id, disabled trigger and bad token all look the same, so trigger
  // ids can't be probed.
  return Response.json({ error: "unauthorized" }, { status: 401 });
}

/**
 * Start a flow from another system.
 *
 *   POST /api/triggers/:id/run
 *   Authorization: Bearer <token>
 *   Idempotency-Key: <optional, repeat-safe>
 *   { "inputs": { "title": "...", "brief": "..." } }
 *
 * 202 { workItemId, url } · 401 · 422 { error, field } · 409 when the flow
 * can't start (deleted/draft) · 413 body too large · 429 rate limited.
 * A repeated Idempotency-Key answers with the original attempt.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const token = bearerToken(request.headers.get("authorization"));
  const trigger = token ? await getTriggerForRequest(id) : null;
  if (
    !trigger ||
    trigger.kind !== "api" ||
    !trigger.enabled ||
    !triggerTokenMatches(token, trigger.secretHash)
  ) {
    return unauthorized();
  }

  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) {
    return Response.json({ error: "Request body is too large" }, { status: 413 });
  }
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) {
    return Response.json({ error: "Request body is too large" }, { status: 413 });
  }
  let body: unknown = {};
  if (text.trim()) {
    try {
      body = JSON.parse(text);
    } catch {
      return Response.json({ error: "Body must be JSON" }, { status: 400 });
    }
  }

  const result = await fireTrigger(trigger, inputsFromBody(body), {
    externalId: idempotencyExternalId(request.headers.get("idempotency-key")),
  });

  const base = {
    eventId: result.eventId,
    status: result.status,
    duplicate: result.duplicate,
  };
  if (result.status === "started" || (result.duplicate && result.status === "pending")) {
    const url = result.workItemId
      ? new URL(workItemHref({ id: result.workItemId }), request.url).toString()
      : null;
    return Response.json(
      { ...base, workItemId: result.workItemId, url },
      { status: 202 },
    );
  }
  if (result.status === "rejected") {
    return Response.json(
      { ...base, error: result.error, field: result.field ?? null },
      { status: result.rateLimited ? 429 : 422 },
    );
  }
  if (result.status === "skipped") {
    return Response.json({ ...base, error: result.error }, { status: 409 });
  }
  return Response.json({ ...base, error: result.error || "Could not start the flow" }, { status: 500 });
}
