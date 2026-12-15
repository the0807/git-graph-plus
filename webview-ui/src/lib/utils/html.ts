/** Escape text for insertion into an HTML string (element content or a quoted attribute). */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const MARKED_ENTITIES: Record<string, string> = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'",
};

/**
 * Undo the one escaping pass marked applies to text meant for HTML output.
 * Used where its tokens are rendered as Svelte text nodes instead, which
 * keep the decoded text inert in the DOM.
 */
export function decodeMarkedText(text: string): string {
  return text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => MARKED_ENTITIES[entity]);
}
