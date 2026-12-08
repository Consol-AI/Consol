import { Suspense } from "react";
import { AppMobileBar } from "@/components/app-mobile-bar";
import {
  MobileBarSkeleton,
  SidebarSkeleton,
} from "@/components/app-chrome-skeleton";
import { AppSidebar } from "@/components/app-sidebar";
import { getViewer, hasAppSession } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { listChatSessions } from "@/lib/sessions";
import { listTargets } from "@/lib/targets";
import {
  listWorkspaceProfiles,
  resolveActiveWorkspace,
} from "@/lib/workspace";

const SIDEBAR_SESSIONS = 10;

async function DesktopSidebar() {
  const viewer = await getViewer();
  if (!viewer) return null;
  const org = await ensureWorkspace(viewer);
  const [sessions, active, workspaces] = await Promise.all([
    listChatSessions({
      organizationId: org.id,
      viewerSub: viewer.sub,
      limit: SIDEBAR_SESSIONS,
    }),
    resolveActiveWorkspace({
      organizationId: org.id,
      actorSub: viewer.sub,
    }),
    listWorkspaceProfiles(org.id),
  ]);
  const targets = active.id ? await listTargets(active.id) : [];
  return (
    <div className="hidden md:flex">
      <AppSidebar
        orgName={org.name}
        viewerName={viewer.name}
        canSignOut={hasAppSession(viewer)}
        sessions={sessions.map((s) => ({
          id: s.id,
          title: s.title,
          last_message_at: s.last_message_at,
        }))}
        activeWorkspace={{
          id: active.id,
          name: active.id ? active.name : org.name,
          setupStatus: active.setupStatus,
        }}
        workspaces={
          workspaces.length > 0
            ? workspaces.map((w) => ({
                id: w.id,
                name: w.name,
                setupStatus: w.setupStatus,
              }))
            : [
                {
                  id: active.id || "",
                  name: active.id ? active.name : org.name,
                  setupStatus: active.setupStatus || "none",
                },
              ]
        }
        spaceCounts={{ targets: targets.length }}
      />
    </div>
  );
}

async function MobileChrome() {
  const viewer = await getViewer();
  if (!viewer) return null;
  const org = await ensureWorkspace(viewer);
  const active = await resolveActiveWorkspace({
    organizationId: org.id,
    actorSub: viewer.sub,
  });
  return (
    <AppMobileBar
      orgName={org.name}
      viewerName={viewer.name}
      canSignOut={hasAppSession(viewer)}
      workspaceName={active.name}
    />
  );
}

/**
 * Sync shell so `/` → `/app` can paint immediately. Auth/workspace work for
 * the chrome streams in behind Suspense; page content uses `loading.tsx`.
 */
export function AppChrome({ children }: { children: React.ReactNode }) {
  return (
    // Viewport-height shell: the sidebar stays put and only <main> scrolls,
    // so full-height pages (chat) can size themselves to the screen.
    <div className="console-shell flex h-dvh overflow-hidden bg-background text-foreground">
      <Suspense fallback={<SidebarSkeleton />}>
        <DesktopSidebar />
      </Suspense>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <Suspense fallback={<MobileBarSkeleton />}>
          <MobileChrome />
        </Suspense>
        <main className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
