/**
 * Whether focus is in a text field (input, textarea, select or editable
 * content), where arrow keys belong to the field and must not move the
 * graph or file-list selection.
 */
export function isTypingInField(el: Element | null = document.activeElement): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}
