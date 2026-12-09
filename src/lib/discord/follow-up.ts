/** Post the final Discord reply after a deferred interaction. */
export async function editDeferredInteraction(input: {
  applicationId: string;
  interactionToken: string;
  content: string;
}): Promise<void> {
  const url = `https://discord.com/api/v10/webhooks/${input.applicationId}/${input.interactionToken}/messages/@original`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ content: input.content }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error(
      `[discord] follow-up failed (${res.status}):`,
      detail.slice(0, 500),
    );
  }
}
