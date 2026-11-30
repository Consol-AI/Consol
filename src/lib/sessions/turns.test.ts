import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deriveTitle, toChatTurns, UNTITLED_SESSION } from "@/lib/sessions/turns";

describe("deriveTitle", () => {
  it("uses the first non-empty line", () => {
    assert.equal(deriveTitle("\n\n  Ship the footer link  \nmore detail"), "Ship the footer link");
  });

  it("collapses whitespace", () => {
    assert.equal(deriveTitle("What   needs\tmy decision?"), "What needs my decision?");
  });

  it("falls back for empty input", () => {
    assert.equal(deriveTitle("   \n  "), UNTITLED_SESSION);
  });

  it("truncates long lines on a word boundary", () => {
    const title = deriveTitle(
      "Please summarize every open work item across all of the flows in this workspace today",
    );
    assert.ok(title.length <= 60, title);
    assert.ok(title.endsWith("…"));
    assert.equal(title, "Please summarize every open work item across all of the…");
  });

  it("hard-cuts a single long word", () => {
    const title = deriveTitle("x".repeat(100));
    assert.equal(title.length, 60);
    assert.ok(title.endsWith("…"));
  });
});

describe("toChatTurns", () => {
  it("drops a leading assistant turn", () => {
    assert.deepEqual(
      toChatTurns(
        [
          { role: "assistant", content: "Started X" },
          { role: "user", content: "hi" },
          { role: "assistant", content: "hello" },
        ],
        12,
      ),
      [
        { role: "user", content: "hi" },
        { role: "assistant", content: "hello" },
      ],
    );
  });

  it("merges back-to-back turns from the same role", () => {
    assert.deepEqual(
      toChatTurns(
        [
          { role: "user", content: "one" },
          { role: "user", content: "two" },
          { role: "assistant", content: "a" },
          { role: "assistant", content: "b" },
        ],
        12,
      ),
      [
        { role: "user", content: "one\n\ntwo" },
        { role: "assistant", content: "a\n\nb" },
      ],
    );
  });

  it("skips system rows and blank content", () => {
    assert.deepEqual(
      toChatTurns(
        [
          { role: "user", content: "q" },
          { role: "system", content: "note" },
          { role: "assistant", content: "   " },
          { role: "user", content: "q2" },
        ],
        12,
      ),
      [{ role: "user", content: "q\n\nq2" }],
    );
  });

  it("keeps only the last N turns and still opens with a user turn", () => {
    const messages = Array.from({ length: 10 }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "assistant",
      content: `m${i}`,
    }));
    assert.deepEqual(toChatTurns(messages, 4), [
      { role: "user", content: "m6" },
      { role: "assistant", content: "m7" },
      { role: "user", content: "m8" },
      { role: "assistant", content: "m9" },
    ]);
    // Odd limit would start on an assistant turn; that turn is dropped.
    assert.deepEqual(toChatTurns(messages, 3), [
      { role: "user", content: "m8" },
      { role: "assistant", content: "m9" },
    ]);
  });

  it("returns nothing for an empty history or zero limit", () => {
    assert.deepEqual(toChatTurns([], 12), []);
    assert.deepEqual(toChatTurns([{ role: "user", content: "x" }], 0), []);
  });
});
