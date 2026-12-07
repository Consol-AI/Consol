import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ChatMessage } from "@/components/chat/chat-message";
import { TypingIndicator } from "@/components/chat/typing-indicator";

/** Visible text of the rendered markup (tags and attributes stripped). */
function text(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

/** All tailwind classes in the markup. */
function classes(html: string): string[] {
  return [...html.matchAll(/class="([^"]*)"/g)].flatMap((m) =>
    m[1].split(/\s+/),
  );
}

const ANIMATION = /(^|:)(animate-|fade-in|slide-in-)/;

describe("ChatMessage", () => {
  it("renders the role label", () => {
    const assistant = renderToStaticMarkup(
      <ChatMessage role="assistant" label="Forge" content="Hello" />,
    );
    assert.match(text(assistant), /^Forge Hello$/);
    assert.match(assistant, /data-role="assistant"/);

    const user = renderToStaticMarkup(
      <ChatMessage role="user" label="You" content="Hi" />,
    );
    // Kept for screen readers; alignment carries it visually.
    assert.match(user, /class="[^"]*sr-only[^"]*">You</);
  });

  it("renders Markdown for the assistant and plain text for the user", () => {
    const assistant = renderToStaticMarkup(
      <ChatMessage role="assistant" label="Forge" content="**bold** text" />,
    );
    assert.match(assistant, /<strong[^>]*>bold<\/strong>/);

    const user = renderToStaticMarkup(
      <ChatMessage role="user" label="You" content="**bold** <b>x</b>" />,
    );
    assert.doesNotMatch(user, /<strong/);
    assert.match(user, /\*\*bold\*\* &lt;b&gt;x&lt;\/b&gt;/);
    assert.match(user, /whitespace-pre-wrap/);
  });

  it("animates only new messages", () => {
    const fromHistory = renderToStaticMarkup(
      <ChatMessage role="assistant" label="Forge" content="Old" />,
    );
    assert.equal(classes(fromHistory).filter((c) => ANIMATION.test(c)).length, 0);

    const fresh = renderToStaticMarkup(
      <ChatMessage role="assistant" label="Forge" content="New" isNew />,
    );
    const motion = classes(fresh).filter((c) => ANIMATION.test(c));
    assert.ok(motion.includes("motion-safe:animate-in"));
  });

  it("gates every motion class on motion-safe", () => {
    const html = renderToStaticMarkup(
      <>
        <ChatMessage role="user" label="You" content="Hi" isNew />
        <ChatMessage role="assistant" label="Forge" content="Hey" isNew />
        <TypingIndicator name="Forge" />
      </>,
    );
    const motion = classes(html).filter(
      (c) => ANIMATION.test(c) || /(^|:)duration-|(^|:)ease-/.test(c),
    );
    assert.ok(motion.length > 0);
    for (const c of motion) {
      assert.ok(c.startsWith("motion-safe:"), `${c} is not motion-safe`);
    }
  });
});

describe("TypingIndicator", () => {
  it("keeps a static label for reduced motion", () => {
    const html = renderToStaticMarkup(<TypingIndicator name="Forge" />);
    assert.match(text(html), /Forge is thinking…/);
    assert.match(html, /role="status"/);
    assert.match(html, /motion-reduce:hidden/);
  });
});
