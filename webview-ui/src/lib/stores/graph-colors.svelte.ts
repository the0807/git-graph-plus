import { DEFAULT_GRAPH_COLORS, DEFAULT_LIGHT_GRAPH_COLORS, SCHEME_ROLE_COLORS, resolveGraphColor, type RoleColors } from '../utils/graph-color';
import { isLightTheme } from '../utils/light-theme';
import { commitStore } from './commits.svelte';

/**
 * Holds the graph rail palette and the role colors pushed from the extension
 * (`gitGraphPlus.graphColorScheme` / `gitGraphPlus.graphColors`). The
 * extension already validates and falls back to the default, so this store
 * only guards against an empty array.
 */
class GraphColorsStore {
  private colors = $state.raw<string[]>(DEFAULT_GRAPH_COLORS);
  private lightColors = $state.raw<string[] | undefined>(DEFAULT_LIGHT_GRAPH_COLORS);
  private light = $state(false);
  /** What the graph draws with in the theme shown. */
  readonly palette = $derived((this.light && this.lightColors) || this.colors);
  roles = $state.raw<RoleColors>(SCHEME_ROLE_COLORS.default);

  set(colors: string[], roles: RoleColors = SCHEME_ROLE_COLORS.default, lightColors?: string[]) {
    const none = colors.length === 0;
    this.colors = none ? DEFAULT_GRAPH_COLORS : colors;
    this.lightColors = none ? DEFAULT_LIGHT_GRAPH_COLORS : lightColors;
    this.roles = roles;
  }

  /** Follow the color theme, also when it changes. Returns how to stop. */
  followTheme(): () => void {
    const apply = () => { this.light = isLightTheme(); };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }

  /** The role colors as the CSS variables pills and badges read (App sets
   *  them on the root): `--role-branch` is a branch badge's color where its
   *  lane is unknown, the palette's first color. */
  get cssVars(): Record<string, string> {
    return {
      '--role-source': this.roles.source,
      '--role-target': this.roles.target,
      '--role-tag': this.roles.tag,
      '--role-worktree': this.roles.worktree,
      '--role-branch': this.palette[0],
    };
  }

  /** The color of `hash`'s graph lane, which its node and branch badges are
   *  drawn in; undefined when the loaded log doesn't have the commit. */
  laneColorOf(hash: string): string | undefined {
    const dot = commitStore.dotOf(hash);
    return dot ? resolveGraphColor(this.palette, dot.color, dot.colorOverride) : undefined;
  }
}

export const graphColorsStore = new GraphColorsStore();
