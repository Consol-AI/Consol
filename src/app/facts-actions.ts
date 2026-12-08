"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireViewer } from "@/lib/auth";
import { syncConnectorNow } from "@/lib/connectors/lifecycle";
import {
  createMetric,
  deleteMetric,
  FactError,
  getMetric,
  hydrateMetric,
  isEditableFactSourceKind,
  isFactValueType,
  parseTypedInput,
  updateMetric,
  type FactSourceConfig,
  type FactSourceKind,
} from "@/lib/facts";
import { assertOrgAccess, ensureWorkspace } from "@/lib/factory";
import { normalizeTags } from "@/lib/knowledge/markdown";

async function viewerOrg() {
  const viewer = await requireViewer();
  const org = await ensureWorkspace(viewer);
  if (!(await assertOrgAccess(org.id, viewer.sub))) {
    throw new Error("Forbidden");
  }
  return { viewer, org };
}

export type FactFormState = { error: string | null };

const OPTION_FIELDS = [
  "decimals",
  "direction",
  "currency",
  "durationUnit",
  "trueLabel",
  "falseLabel",
] as const;

/** `opt_*` form fields → raw options (the store keeps only valid ones per type). */
function formValueOptions(formData: FormData): Record<string, string> {
  const options: Record<string, string> = {};
  for (const field of OPTION_FIELDS) {
    const raw = formData.get(`opt_${field}`);
    if (typeof raw === "string" && raw.trim()) options[field] = raw.trim();
  }
  return options;
}

function formSourceConfig(
  formData: FormData,
  kind: FactSourceKind,
  staticValue: unknown,
): FactSourceConfig {
  if (kind === "http") {
    const headers: Record<string, string> = {};
    const headerName = String(formData.get("headerName") ?? "").trim();
    const headerValue = String(formData.get("headerValue") ?? "").trim();
    if (headerName && headerValue) headers[headerName] = headerValue;
    return {
      url: String(formData.get("httpUrl") ?? ""),
      path: String(formData.get("httpPath") ?? ""),
      ...(Object.keys(headers).length ? { headers } : {}),
    };
  }
  if (kind === "static") return { value: staticValue };
  return {} as Record<string, never>;
}

export async function saveFactAction(
  _prev: FactFormState,
  formData: FormData,
): Promise<FactFormState> {
  const { viewer, org } = await viewerOrg();
  const metricId = String(formData.get("metricId") ?? "").trim() || undefined;
  const sourceKindRaw = String(formData.get("sourceKind") ?? "manual");
  if (!isEditableFactSourceKind(sourceKindRaw)) {
    return { error: "Unknown source kind." };
  }
  const sourceKind = sourceKindRaw;
  const scheduleCron = String(formData.get("scheduleCron") ?? "").trim() || null;
  const scheduleTimezone =
    String(formData.get("scheduleTimezone") ?? "").trim() || "UTC";
  const enabled = formData.get("enabled") === "1";

  const valueTypeRaw = String(formData.get("valueType") ?? "");
  if (!isFactValueType(valueTypeRaw)) {
    return { error: "Choose a type for this fact." };
  }
  const valueType = valueTypeRaw;
  // Parse by the chosen type, never by guessing from the text.
  let manualValue: unknown;
  let staticValue: unknown;
  if (sourceKind === "manual") {
    const parsed = parseTypedInput(valueType, String(formData.get("manualValue") ?? ""));
    if (!parsed.ok) return { error: `Value: ${parsed.error}.` };
    manualValue = parsed.value;
  } else if (sourceKind === "static") {
    const parsed = parseTypedInput(valueType, String(formData.get("staticValue") ?? ""));
    if (!parsed.ok) return { error: `Static value: ${parsed.error}.` };
    if (parsed.value === undefined) return { error: "Static sources need a value." };
    staticValue = parsed.value;
  }

  try {
    const input = {
      key: String(formData.get("key") ?? ""),
      name: String(formData.get("name") ?? ""),
      description: String(formData.get("description") ?? ""),
      unit: String(formData.get("unit") ?? ""),
      tags: normalizeTags(String(formData.get("tags") ?? "")),
      sourceKind,
      sourceConfig: formSourceConfig(formData, sourceKind, staticValue),
      valueType,
      valueOptions: formValueOptions(formData),
      scheduleCron,
      scheduleTimezone,
      enabled,
      manualValue,
      actorSub: viewer.sub,
    };
    const saved = metricId
      ? await updateMetric(org.id, metricId, input)
      : await createMetric(org.id, input);

    // Auto-hydrate HTTP/static on save so agents see a value immediately.
    if (saved.sourceKind === "http" || saved.sourceKind === "static") {
      await hydrateMetric(saved.id, { actorSub: viewer.sub });
    }

    revalidatePath("/app/facts");
    revalidatePath(`/app/facts/${saved.id}`);
    redirect(`/app/facts/${saved.id}?saved=1`);
  } catch (error) {
    if (error instanceof FactError) return { error: error.message };
    throw error;
  }
}

export async function deleteFactAction(formData: FormData) {
  const { org } = await viewerOrg();
  const metricId = String(formData.get("metricId") ?? "").trim();
  if (metricId) await deleteMetric(org.id, metricId);
  revalidatePath("/app/facts");
  redirect("/app/facts");
}

export type HydrateFactState = { error: string | null; ok: boolean };

export async function hydrateFactAction(
  _prev: HydrateFactState,
  formData: FormData,
): Promise<HydrateFactState> {
  const { viewer, org } = await viewerOrg();
  const metricId = String(formData.get("metricId") ?? "").trim();
  if (!metricId) return { error: "Missing fact id.", ok: false };
  const metric = await getMetric(org.id, metricId);
  if (!metric) return { error: "Fact not found.", ok: false };
  if (metric.sourceKind === "connector") {
    // Connector facts refresh by syncing their connector (queued job).
    if (!metric.connectorKey) return { error: "Connector not found.", ok: false };
    const queued = await syncConnectorNow(org.id, metric.connectorKey).catch(() => ({
      ok: false as const,
      error: "Connector not available.",
    }));
    return queued.ok ? { error: null, ok: true } : { error: queued.error, ok: false };
  }
  const result = await hydrateMetric(metric.id, { actorSub: viewer.sub });
  revalidatePath("/app/facts");
  revalidatePath(`/app/facts/${metric.id}`);
  if (result.run.status === "error") {
    return { error: result.run.error || "Hydrate failed.", ok: false };
  }
  return { error: null, ok: true };
}

/** Queue a sync of the connector behind a group of connector facts. */
export async function syncConnectorFactsAction(
  _prev: HydrateFactState,
  formData: FormData,
): Promise<HydrateFactState> {
  const { org } = await viewerOrg();
  const connectorKey = String(formData.get("connectorKey") ?? "").trim();
  if (!connectorKey) return { error: "Connector not found.", ok: false };
  const queued = await syncConnectorNow(org.id, connectorKey).catch(() => ({
    ok: false as const,
    error: "Connector not available.",
  }));
  return queued.ok ? { error: null, ok: true } : { error: queued.error, ok: false };
}

export async function hydrateAllFactsAction(): Promise<HydrateFactState> {
  const { viewer, org } = await viewerOrg();
  const { listMetrics } = await import("@/lib/facts");
  const metrics = await listMetrics(org.id);
  const errors: string[] = [];
  for (const metric of metrics) {
    if (!metric.enabled) continue;
    if (metric.sourceKind === "manual" || metric.sourceKind === "connector") continue;
    const result = await hydrateMetric(metric.id, { actorSub: viewer.sub });
    if (result.run.status === "error") {
      errors.push(`${metric.key}: ${result.run.error}`);
    }
  }
  revalidatePath("/app/facts");
  if (errors.length) {
    return { error: errors.slice(0, 3).join(" · "), ok: false };
  }
  return { error: null, ok: true };
}
