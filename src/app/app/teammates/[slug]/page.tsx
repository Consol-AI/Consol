import Link from "next/link";
import { notFound } from "next/navigation";
import { TeammateChat } from "@/components/teammate-chat";
import { requirePageViewer } from "@/lib/auth";
import {
  formatPersonaTaskMessage,
  getPersonaTask,
  getWorkspacePersonaById,
} from "@/lib/personas";
import { BLANK_DEFAULTS, getPreset } from "@/lib/teammates/presets";
import { getTeammateBySlug } from "@/lib/teammates/registry";
import { refreshTeammateRuntimeStatus } from "@/lib/teammates/runtime";

export default async function TeammateChatPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ task?: string }>;
}) {
  await requirePageViewer();

  const { slug } = await params;
  const { task: taskId } = await searchParams;
  const found = await getTeammateBySlug(slug);
  if (!found) notFound();

  const teammate = await refreshTeammateRuntimeStatus(found);
  const preset = teammate.presetId ? getPreset(teammate.presetId) : undefined;
  let starterPrompt = preset?.starterPrompt ?? BLANK_DEFAULTS.starterPrompt;
  let fromPersonaTask = false;

  if (taskId) {
    const task = await getPersonaTask(taskId);
    if (task) {
      const persona = await getWorkspacePersonaById(task.workspacePersonaId);
      if (persona && persona.teammateSlug === slug) {
        fromPersonaTask = true;
        starterPrompt = formatPersonaTaskMessage({
          persona,
          title: task.title,
          brief: task.brief,
        });
      }
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TeammateChat
        teammate={teammate}
        starterPrompt={starterPrompt}
        fromPersonaTask={fromPersonaTask}
      />
      <p className="sr-only">
        Agent path {teammate.agentPath}.{" "}
        <Link href="/app/teammates">Back to roster</Link>
      </p>
    </div>
  );
}
