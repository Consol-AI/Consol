import { createId } from "@/lib/id";
import { listPacks } from "@/lib/packs/registry";
import { getTextModel } from "@/lib/models";
import { parseProposalJson } from "@/lib/proposals/infer";
import {
  getWorkspaceTemplate,
  listWorkspaceTemplates,
} from "@/lib/workspace/templates";
import type {
  WorkspaceObjective,
  WorkspaceSetupProposal,
} from "@/lib/workspace/types";

function objective(
  title: string,
  successSignal: string,
  priority: number,
): WorkspaceObjective {
  return { id: createId("obj"), title, successSignal, priority };
}

function knownPackIds(): Set<string> {
  return new Set(listPacks().map((p) => p.id));
}

function sanitizePackIds(ids: string[]): string[] {
  const known = knownPackIds();
  const out: string[] = [];
  for (const id of ids) {
    if (known.has(id) && !out.includes(id)) out.push(id);
  }
  return out;
}

/** Build a confirmable proposal from a workspace template. */
export function proposalFromTemplate(
  templateKey: string,
): WorkspaceSetupProposal {
  const template = getWorkspaceTemplate(templateKey);
  if (!template) throw new Error(`Unknown workspace template: ${templateKey}`);
  if (template.key === "blank") {
    return {
      description: "",
      objectives: [],
      packIds: [],
      templateKey: "blank",
      rationale:
        "Blank template — add a description or pick packs before confirming.",
    };
  }
  return {
    description: template.description,
    objectives: template.defaultObjectives.map((o, i) =>
      objective(o.title, o.successSignal, o.priority || i + 1),
    ),
    packIds: sanitizePackIds(template.defaultPackIds),
    templateKey: template.key,
    rationale: `Based on the ${template.name} template.`,
  };
}

/** Keyword heuristic when no model is configured. */
export function proposalFromDescriptionHeuristic(
  description: string,
): WorkspaceSetupProposal {
  const text = description.trim();
  const lower = text.toLowerCase();
  const packIds: string[] = [];

  const listing =
    /\b(listing|directory|venue|marketplace|local|sport|club|bar|suburb)\b/.test(
      lower,
    );
  const seo = /\b(seo|search|traffic|content|guide|organic)\b/.test(lower);
  const outreach =
    /\b(outreach|partner|supplier|venue|sales|crm|claim)\b/.test(lower);
  const ship =
    /\b(ship|product|engineer|code|app|feature|software|saas)\b/.test(lower);
  const insights =
    /\b(metric|analytics|kpi|performance|growth|number|dashboard)\b/.test(
      lower,
    );

  if (listing || seo) packIds.push("grow-search-traffic");
  if (listing || outreach) packIds.push("win-partners");
  if (ship || (!listing && !seo && !outreach)) {
    packIds.push("ship-product-changes");
  }
  if (insights || listing || ship) packIds.push("know-if-working");

  const unique = sanitizePackIds(packIds);
  const templateKey = listing ? "listing-marketplace" : "blank";
  const objectives: WorkspaceObjective[] = [];
  if (unique.includes("grow-search-traffic")) {
    objectives.push(
      objective(
        "Grow qualified search traffic",
        "Organic sessions trending up",
        objectives.length + 1,
      ),
    );
  }
  if (unique.includes("win-partners")) {
    objectives.push(
      objective(
        "Win partners or suppliers",
        "Outreach converted to claims or listings",
        objectives.length + 1,
      ),
    );
  }
  if (unique.includes("ship-product-changes")) {
    objectives.push(
      objective(
        "Ship product changes",
        "Merged PRs that match acceptance criteria",
        objectives.length + 1,
      ),
    );
  }
  if (unique.includes("know-if-working")) {
    objectives.push(
      objective(
        "Know if it is working",
        "Weekly digest with Facts — no invented numbers",
        objectives.length + 1,
      ),
    );
  }

  return {
    description: text.slice(0, 4000),
    objectives,
    packIds: unique,
    templateKey,
    rationale: listing
      ? "Detected a listing / local marketplace shape from your description."
      : "Drafted from your description (no model configured — heuristic).",
  };
}

async function proposalFromModel(
  description: string,
): Promise<WorkspaceSetupProposal | null> {
  const model = getTextModel();
  if (!model) return null;

  const packs = listPacks()
    .map((p) => `- ${p.id}: ${p.outcome} — ${p.summary}`)
    .join("\n");
  const templates = listWorkspaceTemplates()
    .map((t) => `- ${t.key}: ${t.blurb}`)
    .join("\n");

  const system = [
    "You help set up a Consol workspace.",
    "Return ONLY a JSON object with keys:",
    '  description (string), objectives (array of {title, successSignal, priority}),',
    "  packIds (array of pack id strings), templateKey (string or null), rationale (string).",
    "Use only these pack ids:",
    packs,
    "Preferred templateKey values:",
    templates,
    "Prefer listing-marketplace when the business is a directory/local marketplace.",
    "Do not invent pack ids. Keep 1–4 objectives. Be concrete.",
  ].join("\n");

  const text = await model.generate({
    system,
    prompt: description.slice(0, 4000),
  });
  const json = parseProposalJson(text);
  if (!json) return null;

  const objectivesRaw = Array.isArray(json.objectives) ? json.objectives : [];
  const objectives: WorkspaceObjective[] = [];
  for (const item of objectivesRaw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const title = String(row.title ?? "").trim();
    if (!title) continue;
    objectives.push(
      objective(
        title,
        String(row.successSignal ?? ""),
        Number(row.priority) || objectives.length + 1,
      ),
    );
  }

  const packIds = sanitizePackIds(
    Array.isArray(json.packIds) ? json.packIds.map(String) : [],
  );
  const templateKeyRaw =
    typeof json.templateKey === "string" ? json.templateKey.trim() : "";
  const templateKey = getWorkspaceTemplate(templateKeyRaw)
    ? templateKeyRaw
    : packIds.includes("grow-search-traffic") &&
        packIds.includes("win-partners")
      ? "listing-marketplace"
      : "blank";

  return {
    description: String(json.description ?? description).slice(0, 4000),
    objectives:
      objectives.length > 0
        ? objectives
        : proposalFromDescriptionHeuristic(description).objectives,
    packIds:
      packIds.length > 0
        ? packIds
        : proposalFromDescriptionHeuristic(description).packIds,
    templateKey,
    rationale: String(json.rationale ?? "Drafted from your description.").slice(
      0,
      1000,
    ),
  };
}

/** Describe the business → confirmable setup proposal. */
export async function proposeWorkspaceSetup(input: {
  templateKey?: string | null;
  description?: string | null;
}): Promise<WorkspaceSetupProposal> {
  const templateKey = input.templateKey?.trim() || "";
  if (templateKey && templateKey !== "blank") {
    return proposalFromTemplate(templateKey);
  }

  const description = (input.description ?? "").trim();
  if (!description) {
    if (templateKey === "blank") return proposalFromTemplate("blank");
    throw new Error("Pick a template or describe your business.");
  }

  try {
    const fromModel = await proposalFromModel(description);
    if (fromModel) return fromModel;
  } catch (error) {
    console.warn("[workspace] model propose failed, using heuristic", error);
  }
  return proposalFromDescriptionHeuristic(description);
}
