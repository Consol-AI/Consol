"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

type Props = {
  workItemId?: string;
  processId?: string;
  /** Whole workspace (Home). */
  organizationId?: string;
  /** Watch while true (background work queued, build/validate in progress). */
  active: boolean;
  /** Activity stamp the server rendered with; any newer write triggers refresh. */
  stamp: string;
  intervalMs?: number;
  /**
   * When set, keep checking at this slower pace while nothing is active, and
   * check right away when the tab becomes visible again. Without it, an idle
   * page doesn't poll at all.
   */
  idleIntervalMs?: number;
};

/**
 * Refreshes server components when the worker records progress. Read-only:
 * closing the tab no longer stalls any work.
 */
export function LiveRefresh({
  workItemId,
  processId,
  organizationId,
  active,
  stamp: renderedStamp,
  intervalMs = 3000,
  idleIntervalMs,
}: Props) {
  const router = useRouter();
  const lastStamp = useRef(renderedStamp);
  const inFlight = useRef(false);

  useEffect(() => {
    lastStamp.current = renderedStamp;
  }, [renderedStamp]);

  useEffect(() => {
    const pace = active ? intervalMs : idleIntervalMs;
    if (!pace) return;
    const query = workItemId
      ? `itemId=${encodeURIComponent(workItemId)}`
      : processId
        ? `processId=${encodeURIComponent(processId)}`
        : organizationId
          ? `organizationId=${encodeURIComponent(organizationId)}`
          : null;
    if (!query) return;

    let cancelled = false;
    async function tick() {
      if (cancelled || inFlight.current || document.hidden) return;
      inFlight.current = true;
      try {
        const res = await fetch(`/api/work/activity?${query}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as { stamp?: string };
        const stamp = data.stamp ?? "";
        if (stamp !== lastStamp.current) {
          lastStamp.current = stamp;
          router.refresh();
        }
      } catch {
        // ignore transient errors
      } finally {
        inFlight.current = false;
      }
    }

    function onVisible() {
      if (!document.hidden) void tick();
    }

    // Idle pages already rendered fresh; only active ones check immediately.
    if (active) void tick();
    const id = window.setInterval(() => void tick(), pace);
    const watchFocus = Boolean(idleIntervalMs);
    if (watchFocus) document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      if (watchFocus) {
        document.removeEventListener("visibilitychange", onVisible);
      }
    };
  }, [
    active,
    workItemId,
    processId,
    organizationId,
    intervalMs,
    idleIntervalMs,
    router,
  ]);

  return null;
}
