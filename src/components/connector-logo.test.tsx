import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ConnectorLogo, ConnectorLogoTile } from "@/components/connector-logo";
import type { ConnectorKey } from "@/lib/integrations/catalog";

const GMAIL_COLOURS = ["#4285F4", "#34A853", "#FBBC04", "#EA4335", "#C5221F"];

describe("ConnectorLogo", () => {
  it("renders the multi-colour Gmail mark", () => {
    const html = renderToStaticMarkup(<ConnectorLogo connectorKey="gmail" />);
    assert.match(html, /viewBox="52 42 88 66"/);
    for (const colour of GMAIL_COLOURS) {
      assert.ok(html.includes(`fill="${colour}"`), `missing ${colour}`);
    }
    assert.equal((html.match(/<path /g) ?? []).length, 5);
    assert.match(html, /aria-hidden="true"/);
    assert.doesNotMatch(html, /currentColor/);
  });

  it("renders the Google Calendar mark", () => {
    const html = renderToStaticMarkup(
      <ConnectorLogo connectorKey="google-calendar" />,
    );
    assert.match(html, /viewBox="0 0 24 24"/);
    assert.match(html, /fill="#4285F4"/);
    assert.match(html, /M18\.316 5\.684H24v12\.632h-5\.684/);
    assert.doesNotMatch(html, /lucide-cable/);
  });

  it("falls back to the cable icon for connectors without a logo", () => {
    const html = renderToStaticMarkup(
      <ConnectorLogo connectorKey={"unknown" as ConnectorKey} />,
    );
    assert.match(html, /lucide-cable/);
    for (const colour of GMAIL_COLOURS) {
      assert.ok(!html.includes(colour), `unexpected ${colour}`);
    }
  });

  it("frames the Gmail mark in a tile", () => {
    const html = renderToStaticMarkup(
      <ConnectorLogoTile connectorKey="gmail" size="lg" />,
    );
    assert.match(html, /^<span[^>]*size-11/);
    assert.match(html, /viewBox="52 42 88 66"/);
    assert.match(html, /size-5/);
  });
});
