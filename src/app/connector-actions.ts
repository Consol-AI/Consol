"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireViewer } from "@/lib/auth";
import {
  connectApiKey,
  disconnectConnector,
  setConnectorAccessMode,
  syncConnectorNow,
  updateConnectorConfig,
  updateConnectorSchedule,
} from "@/lib/connectors/lifecycle";
import { getConnector } from "@/lib/connectors/registry";
import { assertOrgAccess, ensureWorkspace } from "@/lib/factory";

/**
 * Generic connector actions. Results travel as fixed query codes, never as
 * provider text, and API keys are never echoed back.
 */

async function viewerOrg() {
  const viewer = await requireViewer();
  const org = await ensureWorkspace(viewer);
  if (!(await assertOrgAccess(org.id, viewer.sub))) throw new Error("Forbidden");
  return { viewer, org };
}

function connectorKey(formData: FormData): string {
  const key = String(formData.get("connector") ?? "").trim();
  if (!getConnector(key)) throw new Error("Unknown connector");
  return key;
}

function done(key: string, params: Record<string, string>): never {
  revalidatePath(`/app/connectors/${key}`);
  revalidatePath("/app/connectors");
  const query = new URLSearchParams(params).toString();
  redirect(`/app/connectors/${key}${query ? `?${query}` : ""}`);
}

export async function connectApiKeyAction(formData: FormData) {
  const { viewer, org } = await viewerOrg();
  const key = connectorKey(formData);
  const result = await connectApiKey({
    organizationId: org.id,
    key,
    secret: String(formData.get("secret") ?? ""),
    actorSub: viewer.sub,
  });
  done(key, result.ok ? { connected: "1" } : { error: "test_failed" });
}

export async function syncConnectorAction(formData: FormData) {
  const { org } = await viewerOrg();
  const key = connectorKey(formData);
  const result = await syncConnectorNow(org.id, key);
  done(key, result.ok ? { synced: "queued" } : { error: "not_connected" });
}

export async function disconnectConnectorAction(formData: FormData) {
  const { org } = await viewerOrg();
  const key = connectorKey(formData);
  await disconnectConnector(org.id, key);
  done(key, { disconnected: "1" });
}

export async function updateConnectorScheduleAction(formData: FormData) {
  const { org } = await viewerOrg();
  const key = connectorKey(formData);
  const result = await updateConnectorSchedule({
    organizationId: org.id,
    key,
    cron: String(formData.get("scheduleCron") ?? ""),
    timezone: String(formData.get("scheduleTimezone") ?? "UTC"),
    enabled: formData.get("syncEnabled") === "1",
  });
  done(key, result.ok ? { saved: "1" } : { error: "invalid_schedule" });
}

/**
 * Save the adapter's settings form (fields are posted as `setting:<name>`).
 * The adapter re-validates every value against the provider.
 */
export async function updateConnectorConfigAction(formData: FormData) {
  const { org } = await viewerOrg();
  const key = connectorKey(formData);
  const input: Record<string, string> = {};
  for (const [name, value] of formData.entries()) {
    if (name.startsWith("setting:") && typeof value === "string") {
      input[name.slice("setting:".length)] = value;
    }
  }
  const result = await updateConnectorConfig({ organizationId: org.id, key, input });
  done(
    key,
    result.ok
      ? { saved: "settings" }
      : { error: result.code === "auth" ? "auth" : "invalid_settings" },
  );
}

/**
 * Write access is opt-in: the form must carry `confirmWrite=1` from the
 * confirmation step that names the extra scopes. OAuth connectors then
 * re-run OAuth with read + write scopes.
 */
export async function setConnectorAccessModeAction(formData: FormData) {
  const { viewer, org } = await viewerOrg();
  const key = connectorKey(formData);
  const mode = formData.get("mode") === "readwrite" ? "readwrite" : "read";
  const result = await setConnectorAccessMode({
    organizationId: org.id,
    key,
    mode,
    actorSub: viewer.sub,
    confirmed: formData.get("confirmWrite") === "1",
  });
  if (!result.ok) done(key, { error: "write_not_confirmed" });
  if (result.reauthorize) {
    redirect(
      `/api/connectors/${key}/oauth/start?mode=${mode}${mode === "readwrite" ? "&confirm=1" : ""}`,
    );
  }
  done(key, { saved: "1" });
}
