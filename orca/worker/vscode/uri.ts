import { posix } from 'path';
import { currentScope } from './scope';

interface UriParts { scheme: string; authority: string; path: string; query: string; fragment: string }

const PARTS = /^([a-zA-Z][\w+.-]*):(?:\/\/([^/?#]*))?([^?#]*)(?:\?([^#]*))?(?:#(.*))?$/;

function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s; // a stray % that encodes nothing
  }
}

/** encodeURI, plus the characters that would end the part early. */
const encode = (s: string, ends: RegExp) => encodeURI(s).replace(ends, c => encodeURIComponent(c));

/** Files of a server, whose paths have no drives or backslashes. Kept, as a
 *  Uri may be read outside its tab's scope; not a member, which would make the
 *  type differ from vscode's. */
const serverFiles = new WeakSet<Uri>();

/** The part of vscode.Uri the extension uses, with the same `fsPath` form. */
export class Uri {
  readonly scheme: string;
  readonly authority: string;
  readonly path: string;
  readonly query: string;
  readonly fragment: string;

  private constructor(parts: UriParts, onServer = false) {
    if (onServer) serverFiles.add(this);
    this.scheme = parts.scheme;
    this.authority = parts.authority;
    this.path = parts.path;
    this.query = parts.query;
    this.fragment = parts.fragment;
  }

  static file(fsPath: string): Uri {
    // The plugin's own files are here, whatever the tab shows.
    if (fsPath.startsWith('/') && (currentScope()?.host.id ?? 'local') !== 'local') {
      return new Uri({ scheme: 'file', authority: '', path: fsPath, query: '', fragment: '' }, true);
    }
    let path = process.platform === 'win32' ? fsPath.replace(/\\/g, '/') : fsPath;
    let authority = '';
    if (path.startsWith('//')) { // \\server\share
      const end = path.indexOf('/', 2);
      authority = end < 0 ? path.slice(2) : path.slice(2, end);
      path = end < 0 ? '/' : path.slice(end);
    }
    if (!path.startsWith('/')) path = '/' + path;
    return new Uri({ scheme: 'file', authority, path, query: '', fragment: '' });
  }

  static parse(value: string): Uri {
    const m = PARTS.exec(value);
    if (!m) throw new Error(`Not a URI: ${value}`);
    return new Uri({
      scheme: m[1], authority: decode(m[2] ?? ''), path: decode(m[3]), query: decode(m[4] ?? ''), fragment: decode(m[5] ?? ''),
    });
  }

  static joinPath(base: Uri, ...segments: string[]): Uri {
    return base.with({ path: posix.join(base.path, ...segments) });
  }

  with(change: Partial<UriParts>): Uri {
    const { scheme, authority, path, query, fragment } = this;
    return new Uri({ scheme, authority, path, query, fragment, ...change }, serverFiles.has(this));
  }

  /** As VS Code gives it: a lowercase drive letter, and backslashes on Windows. */
  get fsPath(): string {
    if (serverFiles.has(this)) return this.path;
    let path = this.path;
    if (this.authority && this.scheme === 'file') path = `//${this.authority}${path}`;
    else if (/^\/[a-zA-Z]:/.test(path)) path = path[1].toLowerCase() + path.slice(2);
    return process.platform === 'win32' ? path.replace(/\//g, '\\') : path;
  }

  toString(): string {
    const authority = this.authority || this.scheme === 'file' ? `//${this.authority}` : '';
    const query = this.query && `?${encode(this.query, /#/g)}`;
    const fragment = this.fragment && `#${encodeURI(this.fragment)}`;
    return `${this.scheme}:${authority}${encode(this.path, /[?#]/g)}${query}${fragment}`;
  }
}
