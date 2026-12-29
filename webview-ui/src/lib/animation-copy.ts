let maskSerial = 0;

/** Hide copied IDs and hashes from UI lookups. SVG masks need their own IDs
 * because the copy and the live graph can coexist and both use `url(#…)`. */
export function prepareAnimationCopy(copy: Element): void {
  const maskReferences = new Map<string, string>();
  for (const el of copy.querySelectorAll('[id], [data-hash]')) {
    if (el.id && el.matches('mask')) {
      const oldId = el.id;
      el.id = `${oldId}-ghost-${++maskSerial}`;
      maskReferences.set(`url(#${oldId})`, `url(#${el.id})`);
    } else {
      el.removeAttribute('id');
    }
    el.removeAttribute('data-hash');
  }

  if (maskReferences.size === 0) return;
  for (const el of copy.querySelectorAll('[mask]')) {
    const reference = el.getAttribute('mask');
    const replacement = reference === null ? undefined : maskReferences.get(reference);
    if (replacement !== undefined) el.setAttribute('mask', replacement);
  }
}
