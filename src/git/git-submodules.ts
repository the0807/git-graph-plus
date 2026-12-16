/** The git access GitSubmodules needs, provided by GitService. */
export interface SubmodulesGitHost {
  exec(args: string[]): Promise<string>;
}

/** Submodules: their status, and updating (optionally initializing) them. */
export class GitSubmodules {
  constructor(private readonly git: SubmodulesGitHost) {}

  async submoduleStatus(): Promise<Array<{ hash: string; path: string; status: string }>> {
    const raw = await this.git.exec(['submodule', 'status']);
    // Lines are `<state><sha> <path>[ (<describe>)]`. Not trimmed: a leading
    // space is the "clean" state. The path may hold spaces.
    return raw.split('\n').filter(line => line.trim()).map(line => {
      const match = line.match(/^([+ \-U])([0-9a-f]+) (.+?)(?: \([^()]*\))?$/);
      if (!match) { return { hash: '', path: line.trim(), status: '?' }; }
      return { hash: match[2], path: match[3], status: match[1] === ' ' ? 'clean' : match[1] === '+' ? 'modified' : match[1] === '-' ? 'uninitialized' : 'conflict' };
    });
  }

  async submoduleUpdate(init?: boolean): Promise<string> {
    const args = ['submodule', 'update'];
    if (init) { args.push('--init', '--recursive'); }
    return this.git.exec(args);
  }
}
