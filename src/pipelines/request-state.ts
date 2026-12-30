import type { RequestState } from './types';

/** Nothing more comes of it: it was merged, or closed without that. */
export const isOver = (state: RequestState): boolean => state === 'merged' || state === 'closed';
