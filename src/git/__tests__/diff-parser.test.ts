import { describe, it, expect } from 'vitest';
import { parseDiff, parseNameStatus, parseNumstat } from '../diff-parser';

describe('parseDiff', () => {
  it('gives nothing for empty output', () => {
    expect(parseDiff('')).toEqual([]);
  });

  it('marks the line a missing final newline belongs to', () => {
    const raw = 'diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1,2 +1,2 @@\n x\n-last\n\\ No newline at end of file\n+last\n';
    expect(parseDiff(raw)[0].hunks[0].lines).toEqual([
      { type: 'context', content: 'x', oldLineNumber: 1, newLineNumber: 1 },
      { type: 'delete', content: 'last', oldLineNumber: 2, noNewline: true },
      { type: 'add', content: 'last', newLineNumber: 2 },
    ]);
  });

  it('should parse a simple diff', () => {
    const raw = `diff --git a/src/app.ts b/src/app.ts
index abc123..def456 100644
--- a/src/app.ts
+++ b/src/app.ts
@@ -1,3 +1,4 @@
 line1
-old line
+new line
+added line
 line3`;

    const result = parseDiff(raw);
    expect(result).toHaveLength(1);
    expect(result[0].file).toBe('src/app.ts');
    expect(result[0].isBinary).toBe(false);
    expect(result[0].hunks).toHaveLength(1);
    expect(result[0].hunks[0].lines).toHaveLength(5);

    const lines = result[0].hunks[0].lines;
    expect(lines[0].type).toBe('context');
    expect(lines[1].type).toBe('delete');
    expect(lines[2].type).toBe('add');
    expect(lines[3].type).toBe('add');
    expect(lines[4].type).toBe('context');
  });

  it('keeps the hunks of a text file whose lines mention "Binary files"', () => {
    const raw = `diff --git a/notes.md b/notes.md
index 1111111..2222222 100644
--- a/notes.md
+++ b/notes.md
@@ -1 +1 @@
-old
+Binary files a/x and b/x differ`;
    const result = parseDiff(raw);
    expect(result[0].isBinary).toBe(false);
    expect(result[0].hunks).toHaveLength(1);
  });

  it('marks a binary file, and an image by its extension in any case', () => {
    for (const [file, isImage] of [['image.png', true], ['Logo.PNG', true], ['blob.bin', false]] as const) {
      const raw = `diff --git a/${file} b/${file}\nBinary files a/${file} and b/${file} differ`;
      expect(parseDiff(raw), file).toMatchObject([{ isBinary: true, isImage }]);
    }
  });

  it('unescapes a path git quoted', () => {
    const cases: [string, string][] = [
      ['\\355\\225\\234\\352\\270\\200.txt', '한글.txt'], // non-ASCII comes as octal bytes
      ['with\\ttab.txt', 'with\ttab.txt'],
      ['has\\nnewline.txt', 'has\nnewline.txt'],
      ['has\\rreturn.txt', 'has\rreturn.txt'],
      ['back\\\\slash.txt', 'back\\slash.txt'],
      ['quoted\\".txt', 'quoted".txt'],
      ['a\\ab\\bc\\vd\\fe.txt', 'a\x07b\x08c\x0bd\x0ce.txt'],
      ['foo\\qbar.txt', 'fooqbar.txt'], // an escape git never writes
    ];
    for (const [quoted, file] of cases) {
      const raw = `diff --git "a/${quoted}" "b/${quoted}"\n@@ -1 +1 @@\n-x\n+y`;
      expect(parseDiff(raw).map(d => d.file), quoted).toEqual([file]);
    }
  });

  it('finds an unquoted path, also one with spaces or " b/" in it', () => {
    const hunk = '@@ -1 +1 @@\n-x\n+y';
    const cases: [string, string][] = [
      [`diff --git a/my file.txt b/my file.txt\n${hunk}`, 'my file.txt'],
      [`diff --git a/src/b/util.ts b/src/b/util.ts\n${hunk}`, 'src/b/util.ts'],
      // `--no-prefix` leaves out a/ and b/: the +++ line has the path.
      [`diff --git foo.ts foo.ts\n--- foo.ts\n+++ foo.ts\n${hunk}`, 'foo.ts'],
      ['diff --git foo.ts foo.ts\nold mode 100644\nnew mode 100755', 'unknown'],
      // A folder named "weird b" makes the header ambiguous.
      [`diff --git a/weird b/x.txt b/weird b/x.txt\n--- a/weird b/x.txt\n+++ b/weird b/x.txt\n${hunk}`, 'weird b/x.txt'],
      ['diff --git a/weird b/x.txt b/weird b/x.txt\ndeleted file mode 100644\n--- a/weird b/x.txt\n+++ /dev/null\n@@ -1 +0,0 @@\n-x', 'weird b/x.txt'],
      ['diff --git a/weird b/x.sh b/weird b/x.sh\nold mode 100644\nnew mode 100755', 'weird b/x.sh'],
      ['diff --git a/weird b/x.png b/weird b/x.png\nBinary files a/weird b/x.png and b/weird b/x.png differ', 'weird b/x.png'],
    ];
    for (const [raw, file] of cases) expect(parseDiff(raw).map(d => d.file), raw).toEqual([file]);
  });

  it('should parse multiple file diffs', () => {
    const raw = `diff --git a/file1.ts b/file1.ts
--- a/file1.ts
+++ b/file1.ts
@@ -1,2 +1,2 @@
-old
+new
diff --git a/file2.ts b/file2.ts
--- a/file2.ts
+++ b/file2.ts
@@ -1,2 +1,2 @@
-foo
+bar`;

    const result = parseDiff(raw);
    expect(result).toHaveLength(2);
    expect(result[0].file).toBe('file1.ts');
    expect(result[1].file).toBe('file2.ts');
  });

  describe('edge cases', () => {
    it('hunk header without explicit oldLines/newLines defaults to 1', () => {
      const raw = `diff --git a/f.ts b/f.ts
@@ -1 +1 @@
-x
+y`;
      const result = parseDiff(raw);
      expect(result[0].hunks[0].oldLines).toBe(1);
      expect(result[0].hunks[0].newLines).toBe(1);
    });

    it('keeps an explicit count of 0 for the empty side of an added or deleted file', () => {
      const added = parseDiff('diff --git a/f b/f\n--- /dev/null\n+++ b/f\n@@ -0,0 +1,2 @@\n+a\n+b\n');
      expect(added[0].hunks[0]).toMatchObject({ oldStart: 0, oldLines: 0, newStart: 1, newLines: 2 });
      const deleted = parseDiff('diff --git a/f b/f\n--- a/f\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-a\n-b\n');
      expect(deleted[0].hunks[0]).toMatchObject({ oldStart: 1, oldLines: 2, newStart: 0, newLines: 0 });
    });

    it('content lines before a hunk header are skipped (no currentHunk)', () => {
      const raw = `diff --git a/f.ts b/f.ts
some preamble
+ orphan add
@@ -1 +1 @@
-x
+y`;
      const result = parseDiff(raw);
      expect(result[0].hunks).toHaveLength(1);
      // Orphan "+ orphan add" must not appear among the parsed lines.
      const contents = result[0].hunks[0].lines.map(l => l.content);
      expect(contents).not.toContain(' orphan add');
      expect(parseDiff('diff --git a/f.ts b/f.ts\nnot a hunk\n+line')[0].hunks).toEqual([]);
    });

    it('treats blank lines inside a hunk as context', () => {
      const raw = `diff --git a/f.ts b/f.ts
@@ -1,3 +1,3 @@
 a

 c`;
      const result = parseDiff(raw);
      const ctxLines = result[0].hunks[0].lines.filter(l => l.type === 'context');
      expect(ctxLines).toHaveLength(3);
      expect(ctxLines[1].content).toBe('');
    });
  });

  describe('hunk header without context tail', () => {
    it('resolves a pure rename of a path containing " b/" from the rename lines', () => {
      const raw = `diff --git a/weird b/old.txt b/weird b/new.txt
similarity index 100%
rename from weird b/old.txt
rename to weird b/new.txt`;
      const [d] = parseDiff(raw);
      expect([d.oldFile, d.file]).toEqual(['weird b/old.txt', 'weird b/new.txt']);
    });

    it('does not append a phantom context line for the trailing newline', () => {
      // git diff output ends with a newline; splitting on '\n' yields a final
      // empty string. That artifact must not become a context line in the last
      // hunk (which would also bump the trailing line numbers by one).
      const raw = `diff --git a/f.ts b/f.ts
@@ -1,2 +1,2 @@
 ctx
-old
+new
`;
      const result = parseDiff(raw);
      const lines = result[0].hunks[0].lines;
      expect(lines).toHaveLength(3); // ctx, -old, +new — no trailing empty
      const last = lines[lines.length - 1];
      expect(last.type).toBe('add');
      expect(last.content).toBe('new');
      expect(last.newLineNumber).toBe(2);
    });
  });
});

describe('parseNameStatus', () => {
  it('returns the new path for renames and copies, exposing oldPath', () => {
    // With -z git emits `R<score>\0<old>\0<new>\0` / `C<score>\0<old>\0<new>\0`
    // for renames and copies, and `<status>\0<path>\0` for everything else.
    const raw = 'M\0src/foo.ts\0R100\0old.ts\0new.ts\0C50\0lib/a.ts\0lib/b.ts\0D\0gone.ts\0';
    const result = parseNameStatus(raw);
    expect(result).toEqual([
      { path: 'src/foo.ts', status: 'M' },
      { path: 'new.ts', status: 'R', oldPath: 'old.ts' },
      { path: 'lib/b.ts', status: 'C', oldPath: 'lib/a.ts' },
      { path: 'gone.ts', status: 'D' },
    ]);
  });

  it('keeps paths with quotes, backslashes and tabs as they are', () => {
    expect(parseNameStatus('M\0say "hi".txt\0A\0a\\b\tc.txt\0')).toEqual([
      { path: 'say "hi".txt', status: 'M' },
      { path: 'a\\b\tc.txt', status: 'A' },
    ]);
  });
});

describe('parseNumstat', () => {
  it('names a renamed file by its new path, and leaves out a binary one', () => {
    expect(parseNumstat('3\t1\ta\tb.txt\x000\t2\t\x00old.txt\x00new.txt\x00-\t-\tpic.png\x001\t0\tz\x00')).toEqual([
      { path: 'a\tb.txt', added: 3, deleted: 1 }, { path: 'new.txt', added: 0, deleted: 2 }, { path: 'z', added: 1, deleted: 0 },
    ]);
    expect(parseNumstat('')).toEqual([]);
  });
});
