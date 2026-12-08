import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  defaultSuggestedSlots,
  parseMeetingProposalDraft,
  topicsFromMarkdown,
} from "@/lib/meetings/parse";

describe("parseMeetingProposalDraft", () => {
  it("reads a meeting-proposal fence", () => {
    const draft = parseMeetingProposalDraft(`Here's the setup:

\`\`\`meeting-proposal
{
  "title": "Spec check-in",
  "reason": "Need alignment on scope",
  "durationMinutes": 20,
  "topics": [
    { "title": "Scope", "detail": "In or out of v1?" },
    { "title": "Risks" }
  ],
  "suggestedSlots": [
    { "start": "2026-12-09T15:00:00.000Z", "end": "2026-12-09T15:20:00.000Z", "label": "Tue 3pm" }
  ]
}
\`\`\`

See you then.`);
    assert.ok(draft);
    assert.equal(draft!.title, "Spec check-in");
    assert.equal(draft!.reason, "Need alignment on scope");
    assert.equal(draft!.durationMinutes, 20);
    assert.equal(draft!.topics.length, 2);
    assert.equal(draft!.topics[0]!.detail, "In or out of v1?");
    assert.equal(draft!.suggestedSlots?.length, 1);
  });

  it("accepts nested meeting object and json fence", () => {
    const draft = parseMeetingProposalDraft(`\`\`\`json
{"meeting":{"title":"Ship review","topics":[{"title":"Checks"}]}}
\`\`\``);
    assert.equal(draft?.title, "Ship review");
    assert.equal(draft?.topics[0]?.title, "Checks");
  });

  it("returns null without title or topics", () => {
    assert.equal(parseMeetingProposalDraft("## Just a briefing"), null);
    assert.equal(
      parseMeetingProposalDraft(`\`\`\`meeting-proposal
{"title":"No topics","topics":[]}
\`\`\``),
      null,
    );
  });
});

describe("topicsFromMarkdown", () => {
  it("pulls bullets under Agenda or Topics", () => {
    const topics = topicsFromMarkdown(`## Agenda
- First topic
- **Second** topic

## Progress
- not a topic`);
    assert.deepEqual(
      topics.map((t) => t.title),
      ["First topic", "Second topic"],
    );
  });
});

describe("defaultSuggestedSlots", () => {
  it("returns future weekday slots", () => {
    const monday = new Date("2026-12-07T08:00:00");
    const slots = defaultSuggestedSlots(30, 3, monday);
    assert.equal(slots.length, 3);
    for (const slot of slots) {
      assert.ok(Date.parse(slot.start) > monday.getTime());
      assert.ok(Date.parse(slot.end) > Date.parse(slot.start));
    }
  });
});
