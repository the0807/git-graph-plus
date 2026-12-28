/** What mostly is a default branch, where git doesn't know it (`isDefault`). */
const PRIMARY_BRANCHES = ['main', 'master', 'develop', 'dev', 'trunk'];

interface OrderedBranch { name: string; isDefault?: boolean }

/** The order branches are listed in, in the sidebar and the graph: the default
 *  one, those that are named like one, then the rest by name, in any case. */
export function compareBranches(a: OrderedBranch, b: OrderedBranch): number {
  return rank(a) - rank(b) || a.name.toLowerCase().localeCompare(b.name.toLowerCase());
}

function rank({ name, isDefault }: OrderedBranch): number {
  if (isDefault) return -1;
  const at = PRIMARY_BRANCHES.indexOf(name.toLowerCase());
  return at < 0 ? PRIMARY_BRANCHES.length : at;
}
