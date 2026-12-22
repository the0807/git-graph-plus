/** The source filter's entry for local branches, next to remote names. Git
 *  allows no ':' in a remote's name, so a remote called `local` stays its own. */
export const LOCAL_SOURCE = ':local';

/** The branch filter's name for the checked-out branch, whichever that is: git
 *  resolves it on each log, so the graph follows a checkout. */
export const CHECKED_OUT = 'HEAD';
