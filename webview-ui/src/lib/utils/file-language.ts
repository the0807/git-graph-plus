/** Dotted suffixes of a name, longest first: "a.test.ts" -> ["test.ts", "ts"]. */
export function extensionCandidates(name: string): string[] {
  const out: string[] = [];
  for (let i = name.indexOf('.'); i !== -1; i = name.indexOf('.', i + 1)) {
    const ext = name.slice(i + 1);
    if (ext) out.push(ext);
  }
  return out;
}

/** The language id the editor gives a (lowercased) file name: by its whole
 *  name first, then by its longest known extension. */
export function languageForName(
  maps: { languageByFileName: Record<string, string>; languageByExtension: Record<string, string> },
  name: string,
): string | undefined {
  // Own keys only: a file named `constructor` must not find Object's.
  const own = (map: Record<string, string>, key: string) => Object.hasOwn(map, key) ? map[key] : undefined;
  const byName = own(maps.languageByFileName, name);
  if (byName) return byName;
  for (const ext of extensionCandidates(name)) {
    const id = own(maps.languageByExtension, ext);
    if (id) return id;
  }
  return undefined;
}
