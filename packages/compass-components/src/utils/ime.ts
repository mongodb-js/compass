// Browsers report keyCode 229 for keys pressed during IME composition
// (https://www.w3.org/TR/uievents/#events-composition-key-events), including
// the Enter that confirms the composition. keyCode is deprecated but is the
// only signal some engines set on top of isComposing.
const IME_COMPOSITION_KEY_CODE = 229;

/**
 * Whether the key event is part of an IME composition. Handlers should ignore
 * these so that the Enter confirming a composition commits the text instead
 * of triggering the handler (submit, save, etc.).
 */
export function isIMECompositionEvent(event: {
  isComposing?: boolean;
  keyCode?: number;
}): boolean {
  return (
    event.isComposing === true || event.keyCode === IME_COMPOSITION_KEY_CODE
  );
}
