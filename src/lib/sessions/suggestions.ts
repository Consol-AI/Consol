/** Starter prompts for Forge (Home quick start and the empty session screen). */
export const FORGE_SUGGESTIONS = [
  "What needs my decision today?",
  "Help me grow search traffic for my listing site",
  "Draft partner outreach I can approve before send",
  "What do the numbers say this week, and what next?",
] as const;

/** Longest first message Home hands to a new session via `?q=`. */
export const QUICK_START_MAX = 4000;

type Timers = {
  set: (fn: () => void, ms: number) => unknown;
  clear: (id: unknown) => void;
};

const defaultTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

/**
 * Run `fn` at most once per `guard`, from an effect. The call is deferred a
 * tick and the returned cleanup cancels it, so React StrictMode's
 * mount → unmount → mount runs it once (and the unmount can't abort it
 * half-way); later re-runs with the same guard do nothing.
 */
export function scheduleOnce(
  guard: { current: boolean },
  fn: () => void,
  timers: Timers = defaultTimers,
): () => void {
  if (guard.current) return () => {};
  const id = timers.set(() => {
    if (guard.current) return;
    guard.current = true;
    fn();
  }, 0);
  return () => timers.clear(id);
}

/** URL that opens a new topic session and sends `prompt` as its first message. */
export function newSessionHref(prompt?: string): string {
  const text = prompt?.trim().slice(0, QUICK_START_MAX);
  return text
    ? `/app/sessions/new?q=${encodeURIComponent(text)}`
    : "/app/sessions/new";
}

/** URL that opens the shared Workspace Room, optionally with a first message. */
export function workspaceRoomHref(prompt?: string): string {
  const text = prompt?.trim().slice(0, QUICK_START_MAX);
  return text
    ? `/app/room?q=${encodeURIComponent(text)}`
    : "/app/room";
}
