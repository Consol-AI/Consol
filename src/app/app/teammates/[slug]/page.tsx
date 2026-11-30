import Link from "next/link";
import { notFound } from "next/navigation";
import { SignInRequired } from "@/components/sign-in-required";
import { TeammateChat } from "@/components/teammate-chat";
import { getViewer } from "@/lib/auth";
import { BLANK_DEFAULTS, getPreset } from "@/lib/teammates/presets";
import { getTeammateBySlug } from "@/lib/teammates/registry";
import { refreshTeammateRuntimeStatus } from "@/lib/teammates/runtime";

export default async function TeammateChatPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const viewer = await getViewer();
  if (!viewer) {
    return <SignInRequired />;
  }

  const { slug } = await params;
  const found = await getTeammateBySlug(slug);
  if (!found) notFound();

  const teammate = await refreshTeammateRuntimeStatus(found);
  const preset = teammate.presetId ? getPreset(teammate.presetId) : undefined;
  const starterPrompt =
    preset?.starterPrompt ?? BLANK_DEFAULTS.starterPrompt;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <TeammateChat teammate={teammate} starterPrompt={starterPrompt} />
      <p className="sr-only">
        Agent path {teammate.agentPath}.{" "}
        <Link href="/app/teammates">Back to roster</Link>
      </p>
    </div>
  );
}
