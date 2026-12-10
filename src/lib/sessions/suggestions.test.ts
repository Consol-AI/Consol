import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { statusLine } from "@/lib/home/status";
import {
  newSessionHref,
  workspaceRoomHref,
  QUICK_START_MAX,
  scheduleOnce,
} from "@/lib/sessions/suggestions";

/** Manual timers so tests control when deferred calls run. */
function fakeTimers() {
  let seq = 0;
  const pending = new Map<number, () => void>();
  return {
    timers: {
      set: (fn: () => void) => {
        seq += 1;
        pending.set(seq, fn);
        return seq;
      },
      clear: (id: unknown) => {
        pending.delete(id as number);
      },
    },
    flush() {
      const fns = [...pending.values()];
      pending.clear();
      for (const fn of fns) fn();
    },
  };
}

describe("scheduleOnce (quick-start ?q= auto-send)", () => {
  it("sends once across StrictMode mount → unmount → mount", () => {
    const { timers, flush } = fakeTimers();
    const guard = { current: false };
    let sent = 0;
    const send = () => {
      sent += 1;
    };
    const cleanup = scheduleOnce(guard, send, timers);
    cleanup(); // simulated unmount before the deferred call runs
    scheduleOnce(guard, send, timers);
    flush();
    assert.equal(sent, 1);
  });

  it("never re-sends on later effect runs with the same guard", () => {
    const { timers, flush } = fakeTimers();
    const guard = { current: false };
    let sent = 0;
    scheduleOnce(guard, () => (sent += 1), timers);
    flush();
    scheduleOnce(guard, () => (sent += 1), timers);
    scheduleOnce(guard, () => (sent += 1), timers);
    flush();
    assert.equal(sent, 1);
  });

  it("two effects scheduled before either runs still send once", () => {
    const { timers, flush } = fakeTimers();
    const guard = { current: false };
    let sent = 0;
    scheduleOnce(guard, () => (sent += 1), timers);
    scheduleOnce(guard, () => (sent += 1), timers);
    flush();
    assert.equal(sent, 1);
  });
});

describe("newSessionHref", () => {
  it("encodes the prompt", () => {
    assert.equal(
      newSessionHref("  Ship it & tell me?  "),
      "/app/sessions/new?q=Ship%20it%20%26%20tell%20me%3F",
    );
  });

  it("drops empty prompts and caps long ones", () => {
    assert.equal(newSessionHref("   "), "/app/sessions/new");
    const long = newSessionHref("x".repeat(QUICK_START_MAX + 50));
    assert.equal(long, `/app/sessions/new?q=${"x".repeat(QUICK_START_MAX)}`);
  });
});

describe("workspaceRoomHref", () => {
  it("opens the shared Room with an optional prompt", () => {
    assert.equal(workspaceRoomHref(), "/app/room");
    assert.equal(
      workspaceRoomHref("  We decided: ship the room  "),
      "/app/room?q=We%20decided%3A%20ship%20the%20room",
    );
  });
});

describe("statusLine", () => {
  it("counts proposals as needing you and hides zero failures", () => {
    assert.equal(
      statusLine({ needsYou: 2, proposals: 1, agentsWorking: 2, failed: 0 }),
      "3 need you · 2 agents running",
    );
    assert.equal(
      statusLine({ needsYou: 1, proposals: 0, agentsWorking: 1, failed: 1 }),
      "1 needs you · 1 agent running · 1 failed",
    );
  });
});
