// The commit an Orca release tag points to holds the built plugin in dist-orca/,
// its manifest at the root, where Orca looks for it, the README, which Orca's
// directory links to, and the license. Orca installs everything in it, so the
// source stays out: it is in the commit's parent.

/** Orca's limits for a plugin's folder. */
const MAX_FILES = 2_000;
const MAX_MIB = 50;

/** What Orca's directory (https://orca.dev/plugins/add) refuses: executables,
 *  native modules, archives, and fonts other than WOFF. */
const REFUSED = /\.(?:ttf|otf|ttc|zip|gz|tgz|bz2|xz|7z|rar|tar|jar|vsix|exe|msi|dll|so|dylib|node|wasm|bin|dmg|pkg|deb|rpm|appimage)$/i;

const PREFIX = 'dist-orca/';
const at = path => PREFIX + path;

/** The built plugin's manifest, for the root of the repository. */
export function rootManifest(manifest) {
  const { main, icon, cover, screenshots, contributes: { panels, customEditors, ...contributes } } = manifest;
  return {
    ...manifest,
    main: at(main),
    icon: at(icon),
    ...(cover && { cover: { ...cover, path: at(cover.path) } }),
    ...(screenshots && { screenshots: screenshots.map(s => ({ ...s, path: at(s.path) })) }),
    contributes: {
      ...contributes,
      ...(panels && { panels: panels.map(p => ({ ...p, entry: at(p.entry) })) }),
      ...(customEditors && { customEditors: customEditors.map(e => ({ ...e, entry: at(e.entry), icon: at(e.icon) })) }),
    },
  };
}

/**
 * The README with its links to files of the repository, which a release lacks,
 * pointing to the commit it was built from.
 * @param {string} text
 * @param {string} repository its page on GitHub
 * @param {string} commit
 */
export function absoluteLinks(text, repository, commit) {
  const raw = repository.replace('https://github.com/', 'https://raw.githubusercontent.com/');
  return text.replace(/(\]\(|\b(?:src|href)=")(?![a-z]+:|#)(?:\.\/)?([^)"\s]+)/g, (_, before, path) =>
    before + (/\.(?:png|gif|jpe?g|svg|webp)$/i.test(path) ? `${raw}/${commit}/${path}` : `${repository}/blob/${commit}/${path}`));
}

/**
 * @param {{ mode: string; path: string; size: number }[]} entries as `git ls-tree -r -l` lists them
 * @returns {string[]}
 */
export function treeProblems(entries) {
  const problems = [];
  if (entries.length > MAX_FILES) problems.push(`${entries.length} files, over ${MAX_FILES}`);
  const bytes = entries.reduce((sum, { size }) => sum + size, 0);
  if (bytes > MAX_MIB * 1024 * 1024) problems.push(`${bytes} bytes, over ${MAX_MIB} MiB`);
  for (const { mode, path } of entries) {
    if (mode === '120000') problems.push(`${path} is a symbolic link`);
    else if (mode === '160000') problems.push(`${path} is a submodule`);
    else if (REFUSED.test(path)) problems.push(`${path} is of a type Orca's directory refuses`);
  }
  return problems;
}
