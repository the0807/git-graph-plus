// The palette store's initial values and the fallback for an empty palette.
export { DEFAULT_GRAPH_COLORS, DEFAULT_LIGHT_GRAPH_COLORS, SCHEME_ROLE_COLORS, type RoleColors } from '../../../../src/git/graph-colors';

/**
 * Resolve a graph element's display color: a pattern-matched override wins,
 * otherwise fall back to the auto-assigned palette color (index wraps).
 */
export function resolveGraphColor(palette: string[], index: number, override?: string): string {
  if (override) return override;
  return palette[index % palette.length];
}
