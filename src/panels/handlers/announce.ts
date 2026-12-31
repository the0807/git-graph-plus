import { runInBackground } from '../../utils/background';
import type { PanelContext } from './context';

/**
 * Lets `announce` tell how an operation on `ref` went, by its short name.
 * Asking git for that takes a while, over ssh above all, so the refresh of the
 * graph doesn't wait for it.
 */
export function announceRef(ctx: Pick<PanelContext, 'abbrev'>, ref: string, announce: (name: string) => void): void {
  runInBackground(ctx.abbrev(ref).then(announce), 'telling how an operation went');
}
