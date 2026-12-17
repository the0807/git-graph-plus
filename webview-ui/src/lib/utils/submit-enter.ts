/**
 * Whether `e` is an Enter that submits. The Enter that ends an IME
 * composition (Korean, Chinese, Japanese input) is not: it commits the
 * composed text, and submitting on it would send a half-typed name.
 * Safari reports that Enter with keyCode 229 instead of isComposing.
 */
export function isSubmitEnter(e: KeyboardEvent): boolean {
  return e.key === 'Enter' && !e.isComposing && e.keyCode !== 229;
}
