import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  firstHeading,
  normalizeTags,
  parseMarkdownNote,
  serializeMarkdownNote,
} from "@/lib/knowledge/markdown";

describe("parseMarkdownNote", () => {
  it("reads frontmatter title and inline tags", () => {
    const note = parseMarkdownNote(
      "---\ntitle: Deploy runbook\ntags: [Ops, release notes]\n---\n# Heading\n\nSteps.",
    );
    assert.equal(note.title, "Deploy runbook");
    assert.deepEqual(note.tags, ["ops", "release-notes"]);
    assert.equal(note.body, "# Heading\n\nSteps.");
    assert.deepEqual(note.warnings, []);
  });

  it("reads block list tags and quoted values", () => {
    const note = parseMarkdownNote(
      '---\r\ntitle: "API: auth"\r\ntags:\r\n  - api\r\n  - "#Security"\r\n---\r\nBody',
    );
    assert.equal(note.title, "API: auth");
    assert.deepEqual(note.tags, ["api", "security"]);
    assert.equal(note.body, "Body");
  });

  it("falls back to the first heading, then the filename", () => {
    assert.equal(parseMarkdownNote("intro\n\n## Getting started\ntext").title, "Getting started");
    assert.equal(
      parseMarkdownNote("no heading here", { filename: "docs/team_on-call.md" }).title,
      "team on call",
    );
    assert.equal(parseMarkdownNote("").title, "Untitled note");
  });

  it("ignores headings inside code fences", () => {
    assert.equal(firstHeading("```sh\n# comment\n```\n# Real"), "Real");
  });

  it("loads notes with malformed frontmatter and warns", () => {
    const unclosed = parseMarkdownNote("---\ntitle: Oops\n# Body heading\ntext");
    assert.equal(unclosed.warnings.length, 1);
    assert.equal(unclosed.title, "Body heading");
    assert.match(unclosed.body, /title: Oops/);

    const garbage = parseMarkdownNote("---\n!!! not yaml\n---\n# Kept\nbody", {
      filename: "x.md",
    });
    assert.equal(garbage.warnings.length, 1);
    assert.equal(garbage.title, "Kept");
    assert.equal(garbage.body, "# Kept\nbody");
    assert.deepEqual(garbage.tags, []);
  });

  it("round-trips through serializeMarkdownNote", () => {
    const md = serializeMarkdownNote({
      id: "notes:kbn_1",
      title: 'Say "hi"',
      body: "# Hello\n\nworld",
      tags: ["a", "b"],
    });
    const back = parseMarkdownNote(md);
    assert.deepEqual(back.tags, ["a", "b"]);
    assert.equal(back.body, "# Hello\n\nworld");
    assert.deepEqual(back.warnings, []);
  });
});

describe("normalizeTags", () => {
  it("lowercases, strips #, dedupes and caps", () => {
    assert.deepEqual(normalizeTags("#API, api , Release Notes,,"), ["api", "release-notes"]);
    assert.equal(normalizeTags(Array.from({ length: 30 }, (_, i) => `t${i}`)).length, 20);
  });
});
