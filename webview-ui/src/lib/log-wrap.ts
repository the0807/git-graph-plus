const TAB = 8;
const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}]|\p{Emoji_Presentation}|\ufe0f/u;
const PLAIN = /^[\x20-\x7e]*$/;

const letters = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** The pieces of a line of at most `cols` columns, as a terminal wraps it: in
 *  the middle of words, but not of a letter. Wide ones take two. */
export function wrapLine(text: string, cols: number): { start: number; end: number }[] {
  const whole = { start: 0, end: text.length };
  if (cols < TAB || (text.length * 2 <= cols && !text.includes('\t'))) return [whole];
  const pieces: { start: number; end: number }[] = [];
  let start = 0;
  if (PLAIN.test(text)) {
    for (; start + cols < text.length; start += cols) pieces.push({ start, end: start + cols });
  } else {
    let col = 0;
    for (const { segment, index } of letters.segment(text)) {
      const width = segment === '\t' ? TAB - (col % TAB) : WIDE.test(segment) ? 2 : 1;
      if (col > 0 && col + width > cols) {
        pieces.push({ start, end: index });
        start = index;
        col = segment === '\t' ? TAB : width;
      } else col += width;
    }
  }
  pieces.push({ start, end: text.length });
  return pieces;
}
