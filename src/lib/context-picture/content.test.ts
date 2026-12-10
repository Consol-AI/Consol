import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyPicturePatch,
  cleanPicturePatch,
  formatContextPictureForPrompt,
  parsePictureContent,
} from "@/lib/context-picture/content";
import {
  emptyPictureContent,
  patchHasChanges,
} from "@/lib/context-picture/types";
import { mightUpdateContextPicture } from "@/lib/context-picture/infer";

describe("context picture content", () => {
  it("parses sparse json into full sections", () => {
    const content = parsePictureContent({
      goals: ["Ship room"],
      decisions: [{ text: "Shared room first" }, "legacy string"],
      open_questions: ["Who owns the brief?"],
    });
    assert.deepEqual(content.goals, ["Ship room"]);
    assert.deepEqual(
      content.decisions.map((d) => d.text),
      ["Shared room first", "legacy string"],
    );
    assert.deepEqual(content.openQuestions, ["Who owns the brief?"]);
    assert.deepEqual(content.requirements, []);
    assert.equal(content.notes, "");
  });

  it("applies patches without duplicating", () => {
    const base = emptyPictureContent();
    base.goals = ["A"];
    base.openQuestions = ["Q1", "Q2"];
    const next = applyPicturePatch(base, {
      addGoals: ["A", "B"],
      addDecisions: ["Go shared"],
      resolveOpenQuestions: ["Q1"],
      addOpenQuestions: ["Q3"],
    });
    assert.deepEqual(next.goals, ["A", "B"]);
    assert.deepEqual(
      next.decisions.map((d) => d.text),
      ["Go shared"],
    );
    assert.deepEqual(next.openQuestions, ["Q2", "Q3"]);
  });

  it("formats a prompt block only when non-empty", () => {
    assert.equal(formatContextPictureForPrompt(emptyPictureContent()), null);
    const text = formatContextPictureForPrompt({
      ...emptyPictureContent(),
      decisions: [{ text: "Room is primary" }],
    });
    assert.ok(text?.includes("Room is primary"));
    assert.ok(text?.includes("Context Picture"));
  });

  it("cleans model patches", () => {
    const patch = cleanPicturePatch({
      add_decisions: ["  Use confirm  ", ""],
      skip: true,
    });
    assert.deepEqual(patch, { addDecisions: ["Use confirm"] });
    assert.equal(patchHasChanges(patch!), true);
  });
});

describe("mightUpdateContextPicture", () => {
  it("gates on decision-like language", () => {
    assert.equal(mightUpdateContextPicture("What is open today?"), false);
    assert.equal(
      mightUpdateContextPicture("We decided: ship the room first"),
      true,
    );
  });
});
