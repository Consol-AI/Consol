/**
 * Chat sessions on whatever DB is configured (PGlite by default):
 *
 *   1. Two sessions keep separate message histories (and model turns).
 *   2. A proposal in session A doesn't supersede one in session B.
 *   3. Sidebar ordering follows last activity; archived sessions drop out.
 *   4. Access: another member's private session reads as missing (404),
 *      another org's member is forbidden (403), unknown ids are 404.
 *
 *   npm run smoke:sessions
 */
import { addMessage, ensureWorkspace, listMessages } from "../src/lib/factory";
import { createProposal, listProposals } from "../src/lib/proposals";
import {
  archiveChatSession,
  assertSessionAccess,
  createChatSession,
  deriveTitle,
  listChatSessions,
  renameChatSession,
  toChatTurns,
} from "../src/lib/sessions";
import { createId } from "../src/lib/id";
import { sql } from "../src/lib/db";

function check(label: string, ok: boolean, detail?: unknown) {
  console.log(`${ok ? "ok  " : "FAIL"} ${label}`);
  if (!ok) {
    if (detail !== undefined) console.error(detail);
    throw new Error(`sessions smoke failed: ${label}`);
  }
}

async function main() {
  const run = createId("smk");
  const viewer = { sub: `user:${run}`, name: "Smoke", email: `${run}@example.com` };
  const outsider = { sub: `user:${run}-x`, name: "Other", email: `${run}-x@example.com` };
  const org = await ensureWorkspace(viewer);
  await ensureWorkspace(outsider); // their own, separate org

  // A teammate in the same org whose sessions must stay private.
  const teammateSub = `user:${run}-mate`;
  await sql(
    `insert into memberships (id, organization_id, user_sub, display_name, email)
     values ($1, $2, $3, 'Mate', $4)`,
    [createId("mem"), org.id, teammateSub, `${run}-mate@example.com`],
  );

  const a = await createChatSession({
    organizationId: org.id,
    createdBy: viewer.sub,
    title: deriveTitle("Plan the pricing page\nwith details"),
  });
  const b = await createChatSession({
    organizationId: org.id,
    createdBy: viewer.sub,
    title: deriveTitle("Fix the login bug"),
  });
  check("title derived from first line", a.title === "Plan the pricing page", a.title);

  const post = (sessionId: string, role: "user" | "assistant", content: string) =>
    addMessage({
      organizationId: org.id,
      sessionId,
      role,
      content,
      authorSub: role === "user" ? viewer.sub : null,
      authorName: role === "user" ? viewer.name : "Forge AI",
    });

  await post(a.id, "user", "My favourite colour is teal.");
  const aReply = await post(a.id, "assistant", "Noted: teal.");
  await post(b.id, "user", "The login button does nothing.");
  const bReply = await post(b.id, "assistant", "Let's look at the handler.");

  const aHistory = await listMessages({ sessionId: a.id });
  const bHistory = await listMessages({ sessionId: b.id });
  check("session A has only its messages", aHistory.length === 2 && aHistory.every((m) => m.session_id === a.id));
  check("session B has only its messages", bHistory.length === 2 && bHistory.every((m) => m.session_id === b.id));
  const bTurns = toChatTurns([...bHistory, { role: "user", content: "what did I just say?" }], 12);
  check(
    "model turns for B never mention A",
    bTurns.every((t) => !t.content.includes("teal")) && bTurns.length === 3,
    bTurns,
  );

  const pa = await createProposal({
    organizationId: org.id,
    sessionId: a.id,
    messageId: aReply.id,
    sourceMessageId: null,
    flowKey: "software-delivery",
    inputs: { title: "A" },
    createdBy: viewer.sub,
  });
  const pb = await createProposal({
    organizationId: org.id,
    sessionId: b.id,
    messageId: bReply.id,
    sourceMessageId: null,
    flowKey: "software-delivery",
    inputs: { title: "B" },
    createdBy: viewer.sub,
  });
  const aProps = await listProposals(org.id, { sessionId: a.id });
  const bProps = await listProposals(org.id, { sessionId: b.id });
  check("proposal lists are per session", aProps.length === 1 && aProps[0].id === pa.id && bProps.length === 1 && bProps[0].id === pb.id);
  check("B's proposal did not supersede A's", aProps[0].state === "proposed", aProps[0]);

  const pa2 = await createProposal({
    organizationId: org.id,
    sessionId: a.id,
    messageId: aReply.id,
    sourceMessageId: null,
    flowKey: "software-delivery",
    inputs: { title: "A2" },
    createdBy: viewer.sub,
  });
  const aAfter = await listProposals(org.id, { sessionId: a.id });
  const bAfter = await listProposals(org.id, { sessionId: b.id });
  check(
    "new proposal in A supersedes only A's open one",
    aAfter.find((p) => p.id === pa.id)?.state === "superseded" &&
      aAfter.find((p) => p.id === pa2.id)?.state === "proposed" &&
      bAfter[0].state === "proposed",
  );

  // B had the last activity until A gets a new message.
  await new Promise((r) => setTimeout(r, 20));
  await post(a.id, "user", "Another thought");
  let listed = await listChatSessions({ organizationId: org.id, viewerSub: viewer.sub });
  const ids = listed.map((s) => s.id);
  check("most recently active session is first", ids.indexOf(a.id) < ids.indexOf(b.id), ids);

  await renameChatSession(b.id, "  Login bug triage ");
  await archiveChatSession(b.id);
  listed = await listChatSessions({ organizationId: org.id, viewerSub: viewer.sub });
  const archived = await listChatSessions({ organizationId: org.id, viewerSub: viewer.sub, archived: true });
  check("archived session leaves the default list", !listed.some((s) => s.id === b.id));
  check("archived session is in the archived list, renamed", archived.some((s) => s.id === b.id && s.title === "Login bug triage"), archived);
  check("archived session keeps its messages", (await listMessages({ sessionId: b.id })).length === 2);

  const mine = await assertSessionAccess(a.id, viewer.sub);
  const mate = await assertSessionAccess(a.id, teammateSub);
  const stranger = await assertSessionAccess(a.id, outsider.sub);
  const missing = await assertSessionAccess("ses_does_not_exist", viewer.sub);
  check("owner can open the session", mine.ok);
  check("teammate can't see a private session (404)", !mate.ok && mate.status === 404);
  check("another org is forbidden (403)", !stranger.ok && stranger.status === 403);
  check("unknown session is 404", !missing.ok && missing.status === 404);
  check(
    "teammate's sidebar doesn't list it",
    !(await listChatSessions({ organizationId: org.id, viewerSub: teammateSub })).some((s) => s.id === a.id),
  );

  console.log("sessions smoke: ok");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
