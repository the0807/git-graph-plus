// What Orca's directory asks of a listing's images:
// https://github.com/stablyai/orca/blob/main/docs/reference/plugin-manifest.md
const KB = 1024;
const RULES = {
  icon: { width: 128, height: 128, bytes: 256 * KB },
  cover: { width: 800, height: 500, bytes: 1024 * KB },
  screenshot: { width: 1280, height: 800, bytes: 1536 * KB },
};
const MAX_SCREENSHOTS = 6;
const MAX_SCREENSHOT_BYTES = 8 * KB * KB;

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** An APNG says so in a chunk before the first image data. */
function isAnimated(file) {
  for (let at = 8; at + 8 <= file.length; at += 12 + file.readUInt32BE(at)) {
    const type = file.toString('latin1', at + 4, at + 8);
    if (type === 'acTL') return true;
    if (type === 'IDAT') return false;
  }
  return false;
}

/** @returns {string | null} */
function problemOf(path, file, { width: minWidth, height: minHeight, bytes }) {
  if (file.length < 24 || !file.subarray(0, 8).equals(PNG)) return `${path} is not a PNG`;
  if (isAnimated(file)) return `${path} is animated`;
  const [width, height] = [file.readUInt32BE(16), file.readUInt32BE(20)];
  if (width < minWidth || height < minHeight) return `${path} is ${width}x${height}, under ${minWidth}x${minHeight}`;
  if (file.length > bytes) return `${path} is ${Math.ceil(file.length / KB)} KB, over ${bytes / KB} KB`;
  return null;
}

/**
 * @param {{ icon?: string; cover?: { path: string; alt: string }; screenshots?: { path: string; alt: string }[] }} manifest
 * @param {(path: string) => Promise<Buffer>} readFile
 * @returns {Promise<string[]>}
 */
export async function imageProblems({ icon, cover, screenshots = [] }, readFile) {
  const problems = [];
  let screenshotBytes = 0;

  async function check(path, rule, alt) {
    const file = await readFile(path).catch(() => null);
    if (!file) {
      problems.push(`the listing names ${path}, which is missing`);
      return;
    }
    const problem = problemOf(path, file, rule);
    if (problem) problems.push(problem);
    else if (rule === RULES.icon && file.readUInt32BE(16) !== file.readUInt32BE(20)) problems.push(`${path} is not square`);
    if (alt !== undefined && !alt.trim()) problems.push(`${path} has no alt text`);
    if (rule === RULES.screenshot) screenshotBytes += file.length;
  }

  if (icon) await check(icon, RULES.icon);
  else problems.push('the listing has no icon');
  if (cover) await check(cover.path, RULES.cover, cover.alt ?? '');
  else problems.push('the listing has no cover');
  if (!screenshots.length) problems.push('the listing has no screenshots');
  if (screenshots.length > MAX_SCREENSHOTS) problems.push(`${screenshots.length} screenshots, over ${MAX_SCREENSHOTS}`);
  for (const { path, alt } of screenshots) await check(path, RULES.screenshot, alt ?? '');
  if (screenshotBytes > MAX_SCREENSHOT_BYTES) problems.push(`screenshots are ${Math.ceil(screenshotBytes / KB)} KB, over 8 MB together`);
  return problems;
}
