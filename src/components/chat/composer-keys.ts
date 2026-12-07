/** The parts of a keydown event the composer cares about. */
export type ComposerKeyEvent = {
  key: string;
  shiftKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  /** `KeyboardEvent.isComposing` — true while an IME is composing text. */
  isComposing?: boolean;
  /** Safari reports IME keystrokes as keyCode 229 without `isComposing`. */
  keyCode?: number;
};

export type ComposerKeyState = {
  /** A reply is in flight. */
  pending: boolean;
  /** The surface can stop an in-flight reply (Esc / Stop). */
  canStop: boolean;
};

export type ComposerKeyAction = "send" | "stop" | "newline" | null;

/**
 * Maps a composer keydown to what the chat should do. `null` means "let the
 * textarea handle it" (typing, caret moves, IME confirmation).
 *
 * - Enter / Cmd+Enter / Ctrl+Enter send; Shift+Enter inserts a newline.
 * - Enter while an IME is composing confirms the candidate, never sends.
 * - Esc stops a streaming reply when the surface supports it.
 *
 * Callers still guard empty drafts and pending replies in `send()`.
 */
export function composerKeyAction(
  event: ComposerKeyEvent,
  state: ComposerKeyState,
): ComposerKeyAction {
  if (event.isComposing || event.keyCode === 229) return null;

  if (event.key === "Escape") {
    return state.pending && state.canStop ? "stop" : null;
  }

  if (event.key === "Enter") {
    if (event.shiftKey) return "newline";
    if (event.altKey) return null;
    return "send";
  }

  return null;
}
