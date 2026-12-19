/** `count` of `total` as a whole percentage. A share that only rounds to 0% or
 *  100% says `<1%` / `>99%`: one commit of a thousand is not none. */
export function formatShare(count: number, total: number): string {
  if (total <= 0 || count <= 0) return '0%';
  if (count >= total) return '100%';
  const percent = Math.round((count / total) * 100);
  if (percent === 0) return '<1%';
  if (percent === 100) return '>99%';
  return `${percent}%`;
}
