/** Branches a filter menu shows per list: a repo with thousands of them would
 *  otherwise render them all on open. The menu's search box narrows the rest. */
export const BRANCH_MENU_LIMIT = 200;

/** The branches whose name contains `query`, ignoring case. */
export function filterBranchesByName<T extends { name: string }>(branches: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  return q ? branches.filter(b => b.name.toLowerCase().includes(q)) : branches;
}
