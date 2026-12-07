import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { composerKeyAction } from "@/components/chat/composer-keys";

const idle = { pending: false, canStop: true };
const streaming = { pending: true, canStop: true };

describe("composerKeyAction", () => {
  it("Enter sends", () => {
    assert.equal(composerKeyAction({ key: "Enter" }, idle), "send");
  });

  it("Shift+Enter inserts a newline", () => {
    assert.equal(
      composerKeyAction({ key: "Enter", shiftKey: true }, idle),
      "newline",
    );
  });

  it("Cmd+Enter and Ctrl+Enter send", () => {
    assert.equal(
      composerKeyAction({ key: "Enter", metaKey: true }, idle),
      "send",
    );
    assert.equal(
      composerKeyAction({ key: "Enter", ctrlKey: true }, idle),
      "send",
    );
  });

  it("Enter during IME composition does not send", () => {
    assert.equal(
      composerKeyAction({ key: "Enter", isComposing: true }, idle),
      null,
    );
    // Safari: composition keystrokes arrive as keyCode 229.
    assert.equal(
      composerKeyAction({ key: "Enter", keyCode: 229 }, idle),
      null,
    );
  });

  it("Esc stops only while a stoppable reply is pending", () => {
    assert.equal(composerKeyAction({ key: "Escape" }, streaming), "stop");
    assert.equal(composerKeyAction({ key: "Escape" }, idle), null);
    assert.equal(
      composerKeyAction({ key: "Escape" }, { pending: true, canStop: false }),
      null,
    );
  });

  it("ignores ordinary typing", () => {
    assert.equal(composerKeyAction({ key: "a" }, idle), null);
    assert.equal(composerKeyAction({ key: "ArrowUp" }, streaming), null);
  });
});
