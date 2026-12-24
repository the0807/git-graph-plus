/** A changed span inside a line, as [start, end) offsets into its text. Empty marks an insertion point. */
export interface CharRange {
  start: number;
  end: number;
}

/**
 * Wraps the text at `ranges` of a rendered line in `<span class="className">`;
 * an empty range becomes a zero-width `<span class="className word-empty">`.
 * `html` is a line as the highlighter renders it: escaped text, optionally in
 * flat `<span style>` tokens. Offsets count characters of the unescaped text,
 * so an entity counts as one. A mark is closed before and reopened after every
 * tag it crosses, keeping the markup well nested.
 */
export function markRanges(html: string, ranges: readonly CharRange[], className: string): string {
  if (ranges.length === 0) return html;
  const sorted = [...ranges].sort((x, y) => x.start - y.start || x.end - y.end);
  const spans = sorted.filter((r) => r.end > r.start);
  const points = sorted.filter((r) => r.end === r.start).map((r) => r.start);
  const open = `<span class="${className}">`;
  const close = '</span>';
  const point = `<span class="${className} word-empty"></span>`;
  let out = '';
  let pos = 0; // offset into the unescaped text
  let r = 0;
  let p = 0;
  let inMark = false;
  let i = 0;
  const emitPoints = () => {
    while (p < points.length && points[p] <= pos) {
      if (points[p] === pos) out += inMark ? close + point + open : point;
      p++;
    }
  };
  while (i < html.length) {
    if (html[i] === '<') {
      const tagEnd = html.indexOf('>', i);
      const end = tagEnd === -1 ? html.length : tagEnd + 1;
      out += inMark ? close + html.slice(i, end) + open : html.slice(i, end);
      i = end;
      continue;
    }
    while (r < spans.length && spans[r].end <= pos) r++;
    const want = r < spans.length && spans[r].start <= pos && pos < spans[r].end;
    if (want !== inMark) {
      out += want ? open : close;
      inMark = want;
    }
    emitPoints();
    let ch = html[i];
    if (ch === '&') {
      const semi = html.indexOf(';', i);
      if (semi !== -1 && semi - i <= 8) ch = html.slice(i, semi + 1);
    }
    out += ch;
    i += ch.length;
    pos++;
  }
  if (inMark) out += close;
  inMark = false;
  emitPoints();
  // Drop marks left empty where a tag followed the mark's last character.
  return out.split(open + close).join('');
}
